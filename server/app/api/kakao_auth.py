"""카카오 로그인 라우터 — 카카오로 로그인·가입, 내 정보에서 카카오 계정 연동/해제.

  GET    /auth/kakao/login?next=/app   카카오 동의 화면으로 (로그인 · 연동 안 된 계정은 가입 화면으로)
  POST   /auth/kakao/link              로그인한 회원에 연동 시작 → {url} (웹이 그 주소로 이동)
  DELETE /auth/kakao/link              연동 해제 (비밀번호 없는 카카오 가입 계정은 불가)
  GET    /auth/kakao/callback          카카오가 돌려보내는 주소 (카카오 앱에 Redirect URI로 등록)
  GET    /auth/kakao/signup            가입 대기 중인 카카오 정보 (닉네임)
  POST   /auth/kakao/signup            {invite_code 또는 새 church, nickname} → 비밀번호 없는 회원 + 카카오 연동 + 로그인
                                        (이미 있는 교회는 초대 코드가 맞아야 한다. 새 교회는 관리자 승인 신청만 — 403)

새 교회 가입 신청이 승인을 기다리는 카카오 계정으로 로그인하면 /?kakao=pending (로그인 화면에 안내, 2026-12-28).

state는 무작위 값을 httponly 쿠키에도 넣어 콜백에서 같은지 확인한다 (다른 사람의 인가 코드를 끼워 넣지 못하게).
"""
from __future__ import annotations

import base64
import json
import logging
import secrets
import sqlite3

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse

from server.app import config
from server.app.api.auth import (
    _CHURCH_REQUIRED, _MAX_CHURCH_LEN, _MAX_NICKNAME_LEN, _set_session_cookie, pending_response, signup_church,
    store_church_request, signup_drive_url,
)
from server.app.api.deps import require_user
from server.app.api.rate_limit import limiter
from server.app.models.auth import AuthContext
from server.app.services import auth_service, church_service, church_signup_service
from server.app.services import kakao_auth_service as kakao

logger = logging.getLogger("ppt_gen.server")

router = APIRouter()

STATE_COOKIE = "kakao_oauth"
SIGNUP_COOKIE = "kakao_signup"
COOKIE_PATH = "/auth/kakao"
_STATE_MAX_AGE = 10 * 60


def _redirect_uri(request: Request) -> str:
    return config.KAKAO_REDIRECT_URI or str(request.url_for("kakao_callback"))


def _safe_next(value: str | None) -> str:
    """로그인 뒤 돌아갈 웹 주소 — 이 사이트 안의 경로만 (다른 사이트로 보내는 열린 리다이렉트 방지)."""
    if not value or not value.startswith("/") or value.startswith("//") or "\\" in value or len(value) > 200:
        return "/app"
    return value


def _encode_state(state: str, mode: str, next_path: str, user_id: str = "") -> str:
    raw = json.dumps({"s": state, "m": mode, "n": next_path, "u": user_id}, separators=(",", ":")).encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _decode_state(value: str | None) -> dict | None:
    if not value:
        return None
    try:
        data = json.loads(base64.urlsafe_b64decode(value + "=" * (-len(value) % 4)))
    except (ValueError, TypeError):
        return None
    if not isinstance(data, dict) or data.get("m") not in ("login", "link") or not isinstance(data.get("s"), str):
        return None
    data["n"] = _safe_next(data.get("n"))
    data["u"] = str(data.get("u") or "")
    return data


def _set_cookie(response, name: str, value: str, max_age: int) -> None:
    response.set_cookie(name, value, max_age=max_age, httponly=True, samesite="lax",
                        secure=config.HTTPS_MODE, path=COOKIE_PATH)


def _start(request: Request, mode: str, next_path: str, user_id: str = "") -> tuple[str, str]:
    """카카오 동의 화면 주소와 state 쿠키 값."""
    state = secrets.token_urlsafe(24)
    return kakao.authorize_url(state, _redirect_uri(request)), _encode_state(state, mode, next_path, user_id)


@router.get("/auth/kakao/login")
@limiter.limit("20/minute")
def kakao_login(request: Request, next: str | None = None):
    if not kakao.is_enabled():
        return RedirectResponse("/?kakao=disabled", status_code=302)
    url, state_cookie = _start(request, "login", _safe_next(next))
    response = RedirectResponse(url, status_code=302)
    _set_cookie(response, STATE_COOKIE, state_cookie, _STATE_MAX_AGE)
    return response


@router.post("/auth/kakao/link")
@limiter.limit("10/minute")
def kakao_link_start(request: Request, ctx: AuthContext = Depends(require_user)):
    """연동 시작은 POST — 다른 사이트가 링크 하나로 연동을 시작하지 못하게 (SameSite=Lax 쿠키는 다른 사이트의 POST에 안 실린다)."""
    if not kakao.is_enabled():
        raise HTTPException(404, detail="카카오 로그인이 설정되지 않았습니다.")
    if kakao.get_link(ctx.user_id):
        raise HTTPException(409, detail="이미 카카오 계정이 연동되어 있습니다.")
    url, state_cookie = _start(request, "link", "/me", ctx.user_id)
    response = JSONResponse({"url": url})
    _set_cookie(response, STATE_COOKIE, state_cookie, _STATE_MAX_AGE)
    return response


@router.delete("/auth/kakao/link")
def kakao_unlink(ctx: AuthContext = Depends(require_user)):
    if not auth_service.has_password(ctx.user_id):
        raise HTTPException(
            400, detail="카카오로 가입한 계정은 비밀번호가 없어 연동을 해제하면 로그인할 수 없습니다.")
    if not kakao.unlink(ctx.user_id):
        raise HTTPException(404, detail="연동된 카카오 계정이 없습니다.")
    return {"ok": True}


@router.get("/auth/kakao/callback", name="kakao_callback")
@limiter.limit("30/minute")
def kakao_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    kakao_oauth: str | None = Cookie(default=None),
    session: str | None = Cookie(default=None),
):
    saved = _decode_state(kakao_oauth)
    mode = saved["m"] if saved else "login"
    back = "/me" if mode == "link" else "/"

    def finish(url: str) -> RedirectResponse:
        response = RedirectResponse(url, status_code=302)
        response.delete_cookie(STATE_COOKIE, path=COOKIE_PATH)
        return response

    if not kakao.is_enabled():
        return finish("/?kakao=disabled")
    if saved is None or not state or not secrets.compare_digest(state, saved["s"]):
        return finish(f"{back}?kakao=expired")
    if error or not code:
        return finish(f"{back}?kakao=cancelled")
    try:
        profile = kakao.fetch_profile_for_code(code, _redirect_uri(request))
    except kakao.KakaoError as e:
        logger.warning("[kakao] 로그인 실패: %s", e)
        return finish(f"{back}?kakao=error")

    if mode == "link":
        user = auth_service.get_session_user(session) if session else None
        if user is None or user["id"] != saved["u"]:
            return finish("/me?kakao=expired")
        owner = kakao.linked_user_id(profile.kakao_id)
        if owner == user["id"]:
            return finish("/me?kakao=linked")
        if owner is not None:
            return finish("/me?kakao=taken")
        if kakao.get_link(user["id"]):
            return finish("/me?kakao=already")
        try:
            kakao.link(user["id"], profile)
        except sqlite3.IntegrityError:
            return finish("/me?kakao=taken")
        return finish("/me?kakao=linked")

    user_id = kakao.linked_user_id(profile.kakao_id)
    if user_id is not None:
        kakao.record_login(profile)
        response = finish(saved["n"])
        _set_session_cookie(response, auth_service.create_session(user_id, login_method="kakao"))
        return response

    # 새 교회 가입 신청이 관리자 승인을 기다린다 — 가입 화면 대신 로그인 화면에 안내
    if church_signup_service.pending_for_kakao(profile.kakao_id):
        return finish("/?kakao=pending")

    # 연동된 회원이 없다 → 카카오 정보로 가입 (교회·닉네임은 웹 가입 화면에서)
    response = finish("/signup/kakao")
    _set_cookie(response, SIGNUP_COOKIE, kakao.create_pending_signup(profile),
                kakao.PENDING_SIGNUP_TTL_MINUTES * 60)
    return response


@router.get("/auth/kakao/signup")
def kakao_signup_info(kakao_signup: str | None = Cookie(default=None)):
    profile = kakao.get_pending_signup(kakao_signup)
    if profile is None:
        raise HTTPException(404, detail="카카오 가입 정보가 없거나 만료되었습니다. 카카오로 다시 로그인해 주세요.")
    return {"nickname": profile.nickname, "has_email": bool(profile.email)}


@router.post("/auth/kakao/signup")
@limiter.limit("5/minute")
async def kakao_signup(request: Request, kakao_signup: str | None = Cookie(default=None)):
    data = await request.json()
    church = str(data.get("church") or "").strip()
    nickname = str(data.get("nickname") or "").strip()
    invite_code = str(data.get("invite_code") or "")
    if not church and not church_service.normalize_code(invite_code):
        raise HTTPException(400, detail=_CHURCH_REQUIRED)
    if len(church) > _MAX_CHURCH_LEN:
        raise HTTPException(400, detail=f"교회명은 {_MAX_CHURCH_LEN}자 이하여야 합니다.")
    if not nickname:
        raise HTTPException(400, detail="닉네임을 입력하세요.")
    if len(nickname) > _MAX_NICKNAME_LEN:
        raise HTTPException(400, detail=f"닉네임은 {_MAX_NICKNAME_LEN}자 이하여야 합니다.")

    profile = kakao.get_pending_signup(kakao_signup)
    if profile is None:
        raise HTTPException(404, detail="카카오 가입 정보가 없거나 만료되었습니다. 카카오로 다시 로그인해 주세요.")
    if kakao.linked_user_id(profile.kakao_id):
        raise HTTPException(409, detail="이미 가입된 카카오 계정입니다. 카카오로 로그인해 주세요.")
    if church_signup_service.pending_for_kakao(profile.kakao_id):  # 다른 창에서 이미 신청했다
        return _pending(kakao_signup)
    church, is_new = signup_church(church, invite_code)

    user_id = kakao.new_user_id(profile.kakao_id)
    if is_new:  # 새 교회 — 관리자 승인 신청만 받는다 (승인되면 교회·회원·연동이 생긴다)
        store_church_request(church=church, user_id=user_id, nickname=nickname, email=profile.email,
                             kakao_id=profile.kakao_id, kakao_nickname=profile.nickname,
                             drive_url=signup_drive_url(data))
        return _pending(kakao_signup)
    try:
        kakao.create_user(user_id, church, nickname, profile)
    except sqlite3.IntegrityError:
        raise HTTPException(409, detail="이미 가입된 카카오 계정입니다. 카카오로 로그인해 주세요.")
    kakao.delete_pending_signup(kakao_signup)

    response = JSONResponse({
        "ok": True,
        "user": {"id": user_id, "church": church, "nickname": nickname, "email": profile.email,
                 "has_password": False, "kakao_linked": True, "kakao_nickname": profile.nickname},
    })
    _set_session_cookie(response, auth_service.create_session(user_id, login_method="kakao"))
    response.delete_cookie(SIGNUP_COOKIE, path=COOKIE_PATH)
    return response


def _pending(kakao_signup: str | None) -> JSONResponse:
    """신청을 받았다 (auth.pending_response — 403) — 카카오 가입 대기는 다 썼으니 지운다."""
    kakao.delete_pending_signup(kakao_signup)
    response = pending_response()
    response.delete_cookie(SIGNUP_COOKIE, path=COOKIE_PATH)
    return response
