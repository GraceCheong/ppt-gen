"""템플릿 목록 조회, 프리뷰, 업로드, 삭제 API.

업로드·삭제·기본값 지정은 로그인 사용자만 한다 (교회별 공간). 손님은 모두 같은 'guest' 공간을 보므로,
손님이 바꾸면 다른 모든 손님의 목록과 기본값이 바뀌었다 (2026-12-27까지). 손님의 템플릿 선택은 브라우저에만 남는다.
"""
from __future__ import annotations

import asyncio
import logging
import os
import re
import shutil
import tempfile

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse, Response

from server.app import state
from server.app.api.deps import get_optional_auth_context, require_user
from server.app.api.rate_limit import limiter
from server.app.config import MAX_UPLOAD_BYTES
from server.app.models.auth import AuthContext
from server.app.services.template_preview_service import (
    PreviewUnavailableError,
    get_template_thumbnail,
)
from server.app.services.template_service import (
    _scoped_template_dir,
    _server_template_dir,
    delete_scoped_template,
    list_templates_for_scope,
    resolve_template_path,
)
from server.app.services.template_validator import validate_template
from server.app.services.settings_service import (
    get_scoped_default_template,
    set_scoped_default_template,
)

logger = logging.getLogger("ppt_gen.server")
router = APIRouter()

# 업로드해도 디스크에 이만큼은 남긴다 — 템플릿 업로드가 서버 디스크를 채우지 않게
MIN_FREE_DISK_BYTES = 1024 * 1024 * 1024


def _auth_scope(auth: AuthContext) -> str:
    if auth.mode == "user" and auth.church:
        safe = re.sub(r"[^\w가-힣\-]", "_", auth.church)
        return f"church_{safe}"
    return "guest"


def _sanitize_filename(name: str) -> str:
    """경로 조작을 방지하고 파일명만 남긴다."""
    name = os.path.basename(name)
    name = re.sub(r"[^\w\s가-힣().\-]", "_", name)
    return name.strip() or "template.pptx"


# ── 목록 ────────────────────────────────────────────────────────────────────

@router.get("/api/templates")
def list_templates(auth: AuthContext = Depends(get_optional_auth_context)):
    scope = _auth_scope(auth)
    try:
        items = list_templates_for_scope(scope)
    except Exception as e:
        raise HTTPException(500, detail=f"템플릿 목록 조회 실패: {e}")
    return {"templates": items, "count": len(items), "scope": scope}


# ── 기본 템플릿 ─────────────────────────────────────────────────────────────
# 주의: /default 경로는 /{template_id}/preview 보다 먼저 등록해야 함

@router.get("/api/templates/default")
def get_default(auth: AuthContext = Depends(get_optional_auth_context)):
    scope = _auth_scope(auth)
    template_id = get_scoped_default_template(scope)
    return {"template_id": template_id, "scope": scope}


@router.put("/api/templates/default")
async def set_default(request: Request, auth: AuthContext = Depends(require_user)):
    try:
        data = await request.json()
    except Exception as e:
        raise HTTPException(400, detail=f"JSON 형식이 올바르지 않습니다: {e}")

    template_id = str(data.get("template_id") or "").strip() or None
    scope = _auth_scope(auth)

    if template_id:
        try:
            resolve_template_path(template_id, scope=scope)
        except FileNotFoundError:
            raise HTTPException(404, detail=f"템플릿 '{template_id}'을 찾을 수 없습니다.")

    set_scoped_default_template(template_id, scope)
    logger.info("[template/default] 기본 템플릿 설정: %s (scope=%s)", template_id, scope)
    return {"template_id": template_id, "scope": scope}


# ── 삭제 ────────────────────────────────────────────────────────────────────

@router.delete("/api/templates/{template_id}")
def delete_template(template_id: str, auth: AuthContext = Depends(require_user)):
    scope = _auth_scope(auth)
    try:
        delete_scoped_template(scope, template_id)
    except FileNotFoundError as e:
        raise HTTPException(404, detail=str(e))
    except Exception as e:
        raise HTTPException(500, detail=f"삭제 실패: {e}")
    logger.info("[template/delete] %s 삭제 (scope=%s)", template_id, scope)
    return {"ok": True, "deleted": template_id}


# ── 프리뷰 ──────────────────────────────────────────────────────────────────

@router.get("/api/templates/{template_id}/preview")
async def template_preview(template_id: str, auth: AuthContext = Depends(get_optional_auth_context)):
    scope = _auth_scope(auth)
    try:
        template_path = resolve_template_path(template_id, scope=scope)
    except FileNotFoundError:
        raise HTTPException(404, detail=f"템플릿 '{template_id}'을 찾을 수 없습니다.")

    try:
        loop = asyncio.get_running_loop()
        data, mime = await loop.run_in_executor(
            state.executor,
            get_template_thumbnail,
            template_path,
        )
    except PreviewUnavailableError as e:
        raise HTTPException(503, detail=str(e))
    except Exception as e:
        logger.warning("[template/preview] 실패 template_id=%s: %s", template_id, e)
        raise HTTPException(500, detail=f"프리뷰 생성 실패: {e}")

    return Response(
        content=data,
        media_type=mime,
        headers={"Cache-Control": "public, max-age=3600"},
    )


# ── 업로드 ──────────────────────────────────────────────────────────────────

@router.post("/api/templates/upload")
@limiter.limit("10/hour")
async def upload_template(
    request: Request,
    file: UploadFile = File(...),
    auth: AuthContext = Depends(require_user),
):
    """템플릿 PPTX 업로드 (스코프별 저장) — 로그인 사용자만, 한 사람 시간당 10번.

    호환성을 검사한 후 서버에 저장한다.
    - 호환 불가: HTTP 422 + issues/warnings/layout_names
    - 호환 가능: HTTP 200 + template_id/filename
    - 너무 큼(PORR_MAX_UPLOAD_MB, 기본 50MB): 413 / 서버 디스크 부족: 507
    크기는 다른 업로드와 같은 한도다 — 쓰는 템플릿에 움직이는 배경(GIF)과 내장 글꼴이 들어 100MB가 넘는 것도 있다.
    """
    filename = file.filename or "template.pptx"
    if not filename.lower().endswith(".pptx"):
        raise HTTPException(400, detail=".pptx 파일만 업로드할 수 있습니다.")

    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if not data:
        raise HTTPException(400, detail="업로드된 파일이 비어 있습니다.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, detail=f"템플릿 파일은 {MAX_UPLOAD_BYTES // (1024 * 1024)}MB까지 올릴 수 있습니다.")

    scope = _auth_scope(auth)

    # 임시 파일로 검증
    tmp_fd, tmp_path = tempfile.mkstemp(suffix=".pptx")
    try:
        os.close(tmp_fd)
        with open(tmp_path, "wb") as f:
            f.write(data)

        loop = asyncio.get_running_loop()
        result = await loop.run_in_executor(
            state.executor,
            validate_template,
            tmp_path,
        )

        if not result.compatible:
            return JSONResponse(
                status_code=422,
                content={
                    "compatible": False,
                    "issues": result.issues,
                    "warnings": result.warnings,
                    "layout_names": result.layout_names,
                },
            )

        safe_name = _sanitize_filename(filename)
        dest_dir = _scoped_template_dir(scope)
        if shutil.disk_usage(dest_dir).free - len(data) < MIN_FREE_DISK_BYTES:
            logger.warning("[template/upload] 디스크 여유 부족 — 저장하지 않음 (%s, scope=%s)", safe_name, scope)
            raise HTTPException(507, detail="서버 저장 공간이 부족해 템플릿을 저장하지 못했습니다. 관리자에게 알려 주세요.")
        dest = os.path.join(dest_dir, safe_name)
        shutil.copy2(tmp_path, dest)
        logger.info("[template/upload] 저장 완료: %s (scope=%s, user=%s)", safe_name, scope, auth.user_id)

        template_id = re.sub(r"\.pptx$", "", safe_name, flags=re.IGNORECASE)
        return {
            "compatible": True,
            "template_id": template_id,
            "filename": safe_name,
            "warnings": result.warnings,
            "scope": scope,
        }
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
