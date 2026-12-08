"""곡별 태그 API — 조회는 공개, 수정은 로그인 사용자."""
from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Request

from server.app.api.deps import require_user
from server.app.models.auth import AuthContext
from server.app.services import song_tag_service
from server.app.services.song_tag_service import TagValidationError

logger = logging.getLogger("ppt_gen.server")
router = APIRouter()


@router.get("/api/tags")
def list_tags(q: str = "", limit: int = 100):
    """전체 태그 + 사용 곡 수 (자동완성 추천용)."""
    items = song_tag_service.list_all_tags(q=q, limit=limit)
    return {"items": items, "count": len(items)}


@router.get("/api/songs/tags")
def get_song_tags(title: str = ""):
    if not title.strip():
        raise HTTPException(400, detail="곡 제목(title)을 입력해 주세요.")
    return {
        "title": title.strip(),
        "song_key": song_tag_service.normalize_song_key(title),
        "tags": song_tag_service.get_song_tags(title),
    }


@router.patch("/api/songs/tags")
async def patch_song_tags(request: Request, auth: AuthContext = Depends(require_user)):
    """body: {title, add?: string[], remove?: string[]} — 증분 수정 후 결과 목록 반환."""
    try:
        data = await request.json()
    except Exception:
        raise HTTPException(400, detail="JSON 형식이 올바르지 않습니다.")
    if not isinstance(data, dict):
        raise HTTPException(400, detail="요청 본문은 JSON object여야 합니다.")

    title = str(data.get("title") or "")
    try:
        tags = song_tag_service.patch_song_tags(
            title,
            add=data.get("add"),
            remove=data.get("remove"),
            user_id=auth.user_id or "",
        )
    except TagValidationError as e:
        raise HTTPException(400, detail=str(e))

    logger.info("[tags] patch title=%s by=%s -> %d tags", title.strip(), auth.user_id, len(tags))
    return {
        "title": title.strip(),
        "song_key": song_tag_service.normalize_song_key(title),
        "tags": tags,
    }
