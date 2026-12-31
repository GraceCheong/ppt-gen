"""악보 드라이브 API 라우터."""
from __future__ import annotations

import io
import zipfile

import urllib.parse

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response, StreamingResponse

from server.app.api.deps import require_user
from server.app.api.rate_limit import limiter
from server.app.config import (
    ALLOWED_SHEET_MIME_EXACT,
    ALLOWED_SHEET_MIME_PREFIXES,
    HOME_CHURCH,
    MAX_UPLOAD_BYTES,
)
from server.app.models.auth import AuthContext
from server.app.services import auth_service, church_drive_service, sheet_service
from server.app.services import gdrive_sync

router = APIRouter(prefix="/api/sheets")


def _check_mime(mime_type: str) -> bool:
    if mime_type in ALLOWED_SHEET_MIME_EXACT:
        return True
    for prefix in ALLOWED_SHEET_MIME_PREFIXES:
        if mime_type.startswith(prefix):
            return True
    return False


# ── 권한: 고치기·휴지통·복구는 올린 교회와 관리자만 (sheet_service.can_edit) ─────

def _is_manager(ctx: AuthContext) -> bool:
    return auth_service.is_admin(ctx.user_id) or sheet_service.is_super(ctx.user_id)


def _public(item: dict) -> dict:
    """응답에서 올린 교회 이름을 뺀다 — 다른 교회에 교회 이름을 보이지 않는다 (2026-12-28 결정)."""
    return {k: v for k, v in item.items() if k != "church"}


def _mark(items: list[dict], ctx: AuthContext) -> list[dict]:
    """화면이 수정·휴지통 버튼을 가릴 수 있게 can_edit를 붙이고 교회 이름은 뺀다."""
    manager = _is_manager(ctx)
    return [{**_public(item), "can_edit": sheet_service.can_edit(item, ctx.church, manager)} for item in items]


def _guard(check, target_id: str, ctx: AuthContext, **kwargs) -> None:
    try:
        check(target_id, ctx.church, _is_manager(ctx), **kwargs)
    except FileNotFoundError as e:
        raise HTTPException(404, detail=str(e))
    except PermissionError as e:
        raise HTTPException(403, detail=str(e))


# ── 교회별: 드라이브는 승인된 교회가 자기 것만, 작업 화면의 악보는 HOME_CHURCH 것 ─────

def _require_drive(ctx: AuthContext) -> str:
    if not church_drive_service.is_approved(ctx.church):
        raise HTTPException(403, detail="악보 드라이브는 신청이 승인된 교회만 쓸 수 있습니다.")
    return ctx.church


def _visible_sheet(file_id: str, ctx: AuthContext) -> dict:
    """우리 교회 악보이거나 HOME_CHURCH 악보(작업 화면에서 보는 것)만. 그 밖에는 없는 것처럼 404."""
    sheet = sheet_service.get_sheet(file_id)
    if not sheet or not (sheet["church"] in (ctx.church, HOME_CHURCH) or _is_manager(ctx)):
        raise HTTPException(404, detail="악보를 찾을 수 없습니다.")
    return sheet


def _require_own_folder(folder_id: str | None, church: str) -> None:
    if folder_id and sheet_service.folder_church(folder_id) != church:
        raise HTTPException(404, detail="폴더를 찾을 수 없습니다.")


@router.get("/drive")
def get_drive(ctx: AuthContext = Depends(require_user)):
    """우리 교회 드라이브 상태 — none(신청 전) · pending(승인 대기) · approved."""
    drive = church_drive_service.get_drive(ctx.church)
    return {
        "status": drive["status"] if drive else "none",
        "folder_url": drive["folder_url"] if drive else "",
        "server_account": gdrive_sync.server_account(),
    }


@router.post("/drive")
@limiter.limit("10/hour")
async def request_drive(request: Request, ctx: AuthContext = Depends(require_user)):
    if not ctx.church:
        raise HTTPException(400, detail="교회 정보가 없습니다.")
    data = await request.json()
    try:
        church_drive_service.request_drive(ctx.church, str(data.get("url") or ""), ctx.user_id)
    except ValueError as e:
        raise HTTPException(400, detail=str(e))
    except PermissionError as e:
        raise HTTPException(409, detail=str(e))
    return {"status": "pending"}


# ── is_super 노출 (경로 충돌 방지를 위해 /{file_id} 앞에 배치) ───────────────────

@router.get("/me")
def get_me(ctx: AuthContext = Depends(require_user)):
    return {
        "user_id": ctx.user_id,
        "is_super": sheet_service.is_super(ctx.user_id),
    }


# ── Google Drive 동기화 ─────────────────────────────────────────────────────────

@router.get("/sync/status")
def get_sync_status(ctx: AuthContext = Depends(require_user)):
    church = _require_drive(ctx)
    return {**gdrive_sync.sync_status(), "folder_id": gdrive_sync.folder_for_church(church)}


@router.post("/sync")
def trigger_sync(ctx: AuthContext = Depends(require_user)):
    _require_drive(ctx)
    import threading
    threading.Thread(target=gdrive_sync.sync_once, daemon=True).start()
    return {"message": "동기화가 시작되었습니다."}


# ── 검색 ────────────────────────────────────────────────────────────────────────

@router.get("/search")
def search_sheets(
    q: str = "",
    key_root: str | None = None,
    key_mode: str | None = None,
    folder_id: str | None = None,
    extension: str | None = None,
    is_event_only: bool | None = None,
    has_key: bool | None = None,
    uploaded_by: str | None = None,
    sort_by: str = "uploaded_at",
    sort_dir: str = "desc",
    ctx: AuthContext = Depends(require_user),
):
    items = sheet_service.search_sheets(
        q=q, key_root=key_root, key_mode=key_mode, folder_id=folder_id,
        extension=extension, is_event_only=is_event_only, has_key=has_key,
        uploaded_by=uploaded_by, sort_by=sort_by, sort_dir=sort_dir,
        church=_require_drive(ctx),
    )
    return {"items": _mark(items, ctx), "count": len(items)}


# ── 업로드 ─────────────────────────────────────────────────────────────────────

@router.post("/upload")
async def upload_sheet(
    file: UploadFile = File(...),
    title: str = Form(...),
    key_root: str = Form(...),
    key_mode: str = Form(...),
    page_number: int = Form(1),
    page_count: int | None = Form(None),
    folder_id: str | None = Form(None),
    on_conflict: str = Form("error"),
    subtitle: str = Form(""),
    ctx: AuthContext = Depends(require_user),
):
    church = _require_drive(ctx)
    _require_own_folder(folder_id, church)
    mime_type = file.content_type or ""
    if not _check_mime(mime_type):
        raise HTTPException(400, detail=f"허용되지 않는 파일 형식입니다: {mime_type}")

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(400, detail="빈 파일은 업로드할 수 없습니다.")
    if len(file_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            413,
            detail=f"파일 크기가 제한({MAX_UPLOAD_BYTES // 1024 // 1024}MB)을 초과합니다.",
        )

    if on_conflict not in ("error", "replace", "version"):
        on_conflict = "error"

    try:
        result = sheet_service.upload_sheet(
            display_title=title,
            key_root=key_root,
            key_mode=key_mode,
            page_number=page_number,
            page_count=page_count,
            folder_id=folder_id or None,
            file_bytes=file_bytes,
            original_filename=file.filename or "upload",
            mime_type=mime_type,
            uploaded_by=ctx.user_id,
            on_conflict=on_conflict,
            subtitle=subtitle,
            church=church,
            is_manager=_is_manager(ctx),
            )
    except PermissionError as e:
        raise HTTPException(403, detail=str(e))
    return _public(result)


# ── 휴지통 (경로 충돌 방지를 위해 {file_id} 앞에 배치) ───────────────────────────

@router.get("/trash")
def list_trash(q: str = "", ctx: AuthContext = Depends(require_user)):
    items = sheet_service.list_trash(q, church=_require_drive(ctx))
    return {"items": _mark(items, ctx), "count": len(items)}


# ── 폴더 ────────────────────────────────────────────────────────────────────────

@router.get("/folders")
def list_folders(parent_id: str | None = None, ctx: AuthContext = Depends(require_user)):
    items = sheet_service.list_folders(parent_id, church=_require_drive(ctx))
    return {"items": _mark(items, ctx)}


@router.post("/folders")
async def create_folder(request: Request, ctx: AuthContext = Depends(require_user)):
    church = _require_drive(ctx)
    data = await request.json()
    name = str(data.get("name") or "").strip()
    parent_id = data.get("parent_id") or None
    _require_own_folder(parent_id, church)
    if not name:
        raise HTTPException(400, detail="폴더 이름을 입력하세요.")
    folder = sheet_service.create_folder(name, parent_id, created_by=ctx.user_id, church=church)
    return _public(folder)


@router.patch("/folders/{folder_id}")
async def rename_folder(folder_id: str, request: Request, ctx: AuthContext = Depends(require_user)):
    data = await request.json()
    name = str(data.get("name") or "").strip()
    if not name:
        raise HTTPException(400, detail="폴더 이름을 입력하세요.")
    _guard(sheet_service.ensure_can_edit_folder, folder_id, ctx)
    try:
        folder = sheet_service.rename_folder(folder_id, name)
    except FileNotFoundError as e:
        raise HTTPException(404, detail=str(e))
    return _public(folder)


@router.delete("/folders/{folder_id}")
def delete_folder(folder_id: str, ctx: AuthContext = Depends(require_user)):
    _guard(sheet_service.ensure_can_edit_folder, folder_id, ctx, with_contents=True)
    sheet_service.delete_folder(folder_id, deleted_by=ctx.user_id)
    return {"ok": True}


@router.post("/folders/{folder_id}/restore")
def restore_folder(folder_id: str, ctx: AuthContext = Depends(require_user)):
    _guard(sheet_service.ensure_can_edit_folder, folder_id, ctx)
    try:
        sheet_service.restore_folder(folder_id)
    except FileNotFoundError as e:
        raise HTTPException(404, detail=str(e))
    return {"ok": True}


@router.delete("/folders/{folder_id}/permanent")
def permanent_delete_folder(folder_id: str, ctx: AuthContext = Depends(require_user)):
    if not sheet_service.is_super(ctx.user_id):
        raise HTTPException(403, detail="super 계정만 완전 삭제할 수 있습니다.")
    try:
        sheet_service.permanent_delete_folder(folder_id, by_user=ctx.user_id)
    except FileNotFoundError as e:
        raise HTTPException(404, detail=str(e))
    return {"ok": True}


# ── 곡 DB 연동 ──────────────────────────────────────────────────────────────────

@router.get("/by-title")
def get_sheets_by_title(title: str, ctx: AuthContext = Depends(require_user)):
    """곡 제목의 악보 — 같은 곡에 연결된 악보(띄어쓰기만 다른 이름, 합친 곡의 옛 이름)도 함께."""
    items = sheet_service.get_sheets_for_title(title, HOME_CHURCH)
    can_upload = ctx.church == HOME_CHURCH and church_drive_service.is_approved(ctx.church)
    return {"items": [_public(i) for i in items], "can_upload": can_upload}


@router.get("/by-song/{title_key}")
def get_sheets_by_song(title_key: str, ctx: AuthContext = Depends(require_user)):
    items = sheet_service.get_sheets_by_song(title_key, HOME_CHURCH)
    return {"items": [_public(i) for i in items]}


@router.post("/by-titles")
async def get_sheets_by_titles(request: Request, ctx: AuthContext = Depends(require_user)):
    data = await request.json()
    title_keys = data.get("title_keys") or []
    result = sheet_service.get_sheets_by_titles(title_keys, HOME_CHURCH)
    return {key: [_public(i) for i in items] for key, items in result.items()}


@router.get("/by-song/{title_key}/download")
def download_sheets_by_song_key(
    title_key: str,
    key_root: str = "",
    key_mode: str = "",
    ctx: AuthContext = Depends(require_user),
):
    try:
        files = sheet_service.download_sheets_by_song_key(title_key, key_root, key_mode, HOME_CHURCH)
    except Exception as e:
        raise HTTPException(500, detail=str(e))

    if not files:
        raise HTTPException(404, detail="해당 악보를 찾을 수 없습니다.")

    if len(files) == 1:
        data, filename, mime = files[0]
        return Response(
            content=data,
            media_type=mime,
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )

    # 복수 파일 → ZIP
    key_display = sheet_service.format_key(key_root, key_mode)
    zip_name = f"{title_key}_{key_display}.zip"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for i, (data, filename, _mime) in enumerate(files, start=1):
            # 파일명 중복 방지: 순서 prefix
            arcname = f"{i:02d}_{filename}"
            zf.writestr(arcname, data)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{zip_name}"'},
    )


# ── 개별 파일 ──────────────────────────────────────────────────────────────────

@router.get("/{file_id}")
def get_sheet(file_id: str, ctx: AuthContext = Depends(require_user)):
    return _public(_visible_sheet(file_id, ctx))


def _content_disposition(disposition: str, filename: str) -> str:
    encoded = urllib.parse.quote(filename, safe="")
    return f"{disposition}; filename*=UTF-8''{encoded}"


@router.get("/{file_id}/download")
def download_sheet(file_id: str, ctx: AuthContext = Depends(require_user)):
    _visible_sheet(file_id, ctx)
    try:
        data, filename, mime = sheet_service.download_sheet(file_id)
    except FileNotFoundError as e:
        raise HTTPException(404, detail=str(e))
    return Response(
        content=data,
        media_type=mime,
        headers={"Content-Disposition": _content_disposition("attachment", filename)},
    )


@router.get("/{file_id}/preview")
def preview_sheet(file_id: str, ctx: AuthContext = Depends(require_user)):
    _visible_sheet(file_id, ctx)
    try:
        data, filename, mime = sheet_service.download_sheet(file_id)
    except FileNotFoundError as e:
        raise HTTPException(404, detail=str(e))
    return Response(
        content=data,
        media_type=mime,
        headers={"Content-Disposition": _content_disposition("inline", filename)},
    )


@router.get("/{file_id}/thumb")
def get_sheet_thumb(file_id: str, ctx: AuthContext = Depends(require_user)):
    _visible_sheet(file_id, ctx)
    thumb_path = sheet_service.get_thumb_path(file_id)
    if not thumb_path:
        raise HTTPException(404, detail="썸네일 없음")
    with open(thumb_path, "rb") as f:
        data = f.read()
    return Response(
        content=data,
        media_type="image/jpeg",
        headers={"Cache-Control": "max-age=86400"},
    )


@router.patch("/{file_id}")
async def update_sheet(file_id: str, request: Request, ctx: AuthContext = Depends(require_user)):
    _guard(sheet_service.ensure_can_edit_sheet, file_id, ctx)
    data = await request.json()
    try:
        is_event_only = data.get("is_event_only")
        updated = sheet_service.update_sheet_meta(
            file_id=file_id,
            display_title=data.get("display_title"),
            key_root=data.get("key_root"),
            key_mode=data.get("key_mode"),
            page_number=data.get("page_number"),
            page_count=data.get("page_count"),
            is_event_only=bool(is_event_only) if is_event_only is not None else None,
            subtitle=data.get("subtitle"),
        )
    except FileNotFoundError as e:
        raise HTTPException(404, detail=str(e))
    return _public(updated)


@router.delete("/{file_id}")
def delete_sheet(file_id: str, ctx: AuthContext = Depends(require_user)):
    _guard(sheet_service.ensure_can_edit_sheet, file_id, ctx)
    try:
        sheet_service.delete_sheet(file_id, deleted_by=ctx.user_id)
    except FileNotFoundError as e:
        raise HTTPException(404, detail=str(e))
    return {"ok": True}


@router.post("/{file_id}/restore")
def restore_sheet(file_id: str, ctx: AuthContext = Depends(require_user)):
    _guard(sheet_service.ensure_can_edit_sheet, file_id, ctx)
    try:
        result = sheet_service.restore_sheet(file_id)
    except FileNotFoundError as e:
        raise HTTPException(404, detail=str(e))
    return _public(result)


@router.delete("/{file_id}/permanent")
def permanent_delete_sheet(file_id: str, ctx: AuthContext = Depends(require_user)):
    if not sheet_service.is_super(ctx.user_id):
        raise HTTPException(403, detail="super 계정만 완전 삭제할 수 있습니다.")
    try:
        sheet_service.permanent_delete_sheet(file_id, by_user=ctx.user_id)
    except FileNotFoundError as e:
        raise HTTPException(404, detail=str(e))
    except PermissionError as e:
        raise HTTPException(403, detail=str(e))
    return {"ok": True}
