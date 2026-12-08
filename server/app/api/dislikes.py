"""'이 노래 싫어요' 게시판 API — 로그인 사용자 전용, 교회별로 분리된다.

교회는 항상 세션(auth.church)에서 가져온다. 클라이언트가 보낸 church 값은 받지 않는다.
"""
from __future__ import annotations

import asyncio
import logging

from fastapi import APIRouter, Depends, HTTPException, Request

from server.app.api.deps import require_user
from server.app.models.auth import AuthContext
from server.app.services import auth_service, dislike_service
from server.app.services.dislike_service import DislikeError, VideoMeta

logger = logging.getLogger("ppt_gen.server")
router = APIRouter(prefix="/api/dislikes")


def _raise(e: DislikeError) -> None:
    raise HTTPException(e.status_code, detail=str(e))


@router.get("")
def list_dislikes(auth: AuthContext = Depends(require_user)):
    items = dislike_service.list_dislikes(
        auth.church or "", auth.user_id or "", auth_service.is_admin(auth.user_id or "")
    )
    return {"items": items, "count": len(items)}


@router.post("")
async def create_dislike(request: Request, auth: AuthContext = Depends(require_user)):
    """body: {url, title?} — 새 곡이면 등록 + 싫어요 1표, 이미 있으면 싫어요 1표만 더한다."""
    try:
        data = await request.json()
    except Exception:
        raise HTTPException(400, detail="JSON 형식이 올바르지 않습니다.")
    if not isinstance(data, dict):
        raise HTTPException(400, detail="요청 본문은 JSON object여야 합니다.")

    url = str(data.get("url") or "").strip()
    title = str(data.get("title") or "").strip()
    if not url:
        raise HTTPException(400, detail="링크(url)를 입력해 주세요.")
    if len(title) > dislike_service.MAX_TITLE_LEN:
        raise HTTPException(400, detail=f"곡 제목은 {dislike_service.MAX_TITLE_LEN}자 이하로 입력해 주세요.")

    parsed = dislike_service.parse_youtube_url(url)
    if parsed is None:
        raise HTTPException(400, detail="YouTube 또는 YouTube Music 영상 링크만 등록할 수 있습니다.")
    video_id, source = parsed

    church = auth.church or ""
    user_id = auth.user_id or ""
    existing = dislike_service.find_by_video(church, video_id)

    # 새 곡이거나 기존 항목 제목이 비어 있을 때만 YouTube에 메타데이터를 묻는다
    meta = VideoMeta("unknown")
    if existing is None or not existing.get("title"):
        meta = await asyncio.to_thread(dislike_service.fetch_oembed, video_id)
        if meta.status == "not_found" and existing is None:
            raise HTTPException(400, detail="영상을 찾을 수 없습니다. 링크를 다시 확인해 주세요.")

    try:
        item, created, already_voted = dislike_service.create_or_vote(
            church=church,
            user_id=user_id,
            video_id=video_id,
            source=source,
            title=title or meta.title,
            author=meta.author,
            embeddable=meta.status != "not_embeddable",
            viewer_is_admin=auth_service.is_admin(user_id),
        )
    except DislikeError as e:
        _raise(e)

    logger.info(
        "[dislikes] church=%s video=%s created=%s already_voted=%s meta=%s",
        church, video_id, created, already_voted, meta.status,
    )
    return {"item": item, "created": created, "already_voted": already_voted}


@router.put("/{song_id}/vote")
def add_vote(song_id: str, auth: AuthContext = Depends(require_user)):
    try:
        item = dislike_service.set_vote(
            song_id, auth.church or "", auth.user_id or "", True,
            auth_service.is_admin(auth.user_id or ""),
        )
    except DislikeError as e:
        _raise(e)
    return {"item": item}


@router.delete("/{song_id}/vote")
def remove_vote(song_id: str, auth: AuthContext = Depends(require_user)):
    try:
        item = dislike_service.set_vote(
            song_id, auth.church or "", auth.user_id or "", False,
            auth_service.is_admin(auth.user_id or ""),
        )
    except DislikeError as e:
        _raise(e)
    return {"item": item}


@router.delete("/{song_id}")
def delete_dislike(song_id: str, auth: AuthContext = Depends(require_user)):
    try:
        dislike_service.delete_dislike(
            song_id, auth.church or "", auth.user_id or "",
            auth_service.is_admin(auth.user_id or ""),
        )
    except DislikeError as e:
        _raise(e)
    logger.info("[dislikes] deleted id=%s by=%s", song_id, auth.user_id)
    return {"ok": True}
