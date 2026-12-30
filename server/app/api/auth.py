"""인증 라우터 — 회원가입, 로그인, 로그아웃, 현재 사용자 조회."""
from __future__ import annotations

import re

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response
from fastapi.responses import HTMLResponse, JSONResponse

from server.app.api.deps import require_admin, require_user
from server.app.api.rate_limit import limiter
from server.app.config import HTTPS_MODE, PASSWORD_RESET_TTL_HOURS, PUBLIC_BASE_URL
from server.app.models.auth import AuthContext
from server.app.services import auth_service, church_service, church_signup_service, email_service

router = APIRouter()

_ID_RE = re.compile(r"^[A-Za-z0-9_\-]{2,30}$")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_MIN_PW_LEN = 8
_MAX_CHURCH_LEN = 50
_MAX_NICKNAME_LEN = 50
_CHURCH_REQUIRED = "초대 코드나 교회 이름을 입력하세요."
# 웹 가입 화면은 이 문구로 '이미 있는 교회예요…' 안내를 띄운다 (apps/web/src/lib/inviteCode.ts isExistingChurchError)
_EXISTING_CHURCH = "이미 있는 교회입니다. 교회 멤버에게 받은 초대 코드를 입력해 주세요."
_WRONG_CODE = "초대 코드가 맞지 않습니다. 교회 멤버에게 다시 확인해 주세요."
_ID_TAKEN = "이미 사용 중인 ID입니다."
# 새 교회 가입 신청을 받았을 때 · 승인 전에 로그인할 때 (403). 웹은 이 문구로 알아본다 (apps/web/src/lib/pendingApproval.ts)
PENDING_APPROVAL = "관리자 승인 후 로그인할 수 있어요."
_SESSION_MAX_AGE = 30 * 24 * 3600  # 30일


def _set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        "session",
        token,
        httponly=True,
        samesite="lax",
        max_age=_SESSION_MAX_AGE,
        secure=HTTPS_MODE,
    )


@router.get("/auth/churches")
def get_churches():
    """예전 가입 화면의 교회 목록 — 닫았다 (2026-12-28). 교회 이름이 바깥에 보이지 않게, 가입은 초대 코드나 새 교회 이름으로.
    예전 화면은 목록을 받지 못하면 교회 이름 직접 입력으로 바뀐다."""
    raise HTTPException(410, detail="교회 목록은 더 이상 제공하지 않습니다.")


def require_invite_code(church: str, invite_code: str | None) -> str | None:
    """이미 있는 교회에 가입할 교회 이름 — 그 교회 초대 코드가 맞아야 한다. 없는 교회면 None (관리자 승인 신청으로 간다).

    띄어쓰기만 다른 이름('우리 교회' ↔ '우리교회')도 이미 있는 교회다 — 코드가 맞으면 그 교회의 이름으로 가입하고,
    조용히 빈 교회를 하나 더 만들지 않는다 (2026-12-28).
    승인을 기다리는 신청과 같은 이름(띄어쓰기 무시)도 이미 있는 교회처럼 400 — 같은 이름의 신청이 둘 생기지 않게.
    """
    same = church_service.churches_named(church)
    if not same:
        if church_signup_service.pending_church_named(church):
            raise HTTPException(400, detail=_EXISTING_CHURCH)
        return None
    if not church_service.normalize_code(invite_code):
        raise HTTPException(400, detail=_EXISTING_CHURCH)
    for name in same:
        if church_service.code_matches(name, invite_code):
            return name
    raise HTTPException(403, detail=_WRONG_CODE)


def signup_church(church: str, invite_code: str | None) -> tuple[str, bool]:
    """가입할 교회와 새 교회인지 (회원가입·카카오 가입 공통) — (이미 있는 교회 이름, False) 또는 (새 교회 이름, True).

    - 교회 이름 없이 초대 코드만 오면 그 코드의 교회 — 가입 화면은 교회 목록 없이 코드나 새 교회 이름을 받는다 (2026-12-28).
    - 교회 이름이 오면: 이미 있는 교회(띄어쓰기만 다른 이름도)는 그 교회 코드가 맞아야 한다 (예전 화면은 교회 이름과 코드를 같이 보낸다).
    - 없는 교회면 바로 만들지 않는다 — 부르는 쪽이 관리자 승인 신청을 받는다 (2026-12-28 사용자가 정함).
    """
    church = church.strip()
    if church_service.name_key(church):  # 보이지 않는 글자('ㅤ', zero-width space)뿐인 이름은 이름이 없는 것과 같다
        found = require_invite_code(church, invite_code)
        return (church, True) if found is None else (found, False)
    if not church_service.normalize_code(invite_code):
        raise HTTPException(400, detail=_CHURCH_REQUIRED)
    found = church_service.church_for_code(invite_code)
    if found is None:
        raise HTTPException(403, detail=_WRONG_CODE)
    return found, False


def store_church_request(**fields) -> None:
    """새 교회 가입 신청을 저장한다 (church_signup_service.create_request). 겹치면 가입 화면에 맞는 오류로."""
    try:
        church_signup_service.create_request(**fields)
    except church_signup_service.RequestConflict as e:
        if e.reason == "church":  # 그 사이 같은 이름의 교회나 신청이 생겼다
            raise HTTPException(400, detail=_EXISTING_CHURCH)
        if e.reason == "user_id":
            raise HTTPException(409, detail=_ID_TAKEN)
        # 'kakao' — 이 카카오 계정은 이미 신청했다: 승인을 기다리라는 같은 안내


def pending_response() -> JSONResponse:
    """신청을 받았다 — 403과 PENDING_APPROVAL, 세션은 주지 않는다.

    2xx가 아닌 까닭: 배포 전에 열린 예전 화면은 가입 요청이 2xx면 로그인된 것처럼 바뀐다(회원 정보 없이).
    403이면 이 문구를 오류 칸에 그대로 보여 준다. 새 화면은 이 문구로 신청이 된 것을 알아보고 폼 자리에 안내를 띄운다.
    """
    return JSONResponse({"detail": PENDING_APPROVAL}, status_code=403)


@router.get("/auth/church/invite")
def get_church_invite(ctx: AuthContext = Depends(require_user)):
    """내 교회 초대 코드 — 같은 교회 사람이 가입할 때 입력한다."""
    if not ctx.church:
        raise HTTPException(404, detail="교회 정보가 없습니다.")
    return {"church": ctx.church, "invite_code": church_service.invite_code(ctx.church)}


@router.post("/auth/church/invite")
@limiter.limit("10/hour")
def rotate_church_invite(request: Request, ctx: AuthContext = Depends(require_user)):
    """초대 코드를 새로 만든다 — 예전 코드로는 더 가입할 수 없다 (이미 가입한 회원은 그대로)."""
    if not ctx.church:
        raise HTTPException(404, detail="교회 정보가 없습니다.")
    return {"church": ctx.church, "invite_code": church_service.rotate_invite_code(ctx.church)}


@router.get("/auth/check-id")
@limiter.limit("20/minute")
def check_id(request: Request, id: str):
    """ID 사용 가능 여부를 반환한다."""
    if not _ID_RE.match(id):
        return {
            "available": False,
            "reason": "ID는 영문·숫자·_·- 만 사용할 수 있으며 2~30자여야 합니다.",
        }
    # 승인을 기다리는 새 교회 신청의 아이디도 쓰는 중이다
    return {"available": not church_signup_service.user_id_taken(id)}


@router.post("/auth/signup")
@limiter.limit("5/minute")
async def signup(request: Request, response: Response):
    """회원가입 후 자동 로그인한다. 새 교회면 관리자 승인 신청만 받는다 (403 PENDING_APPROVAL, 세션 없음)."""
    data = await request.json()
    church = str(data.get("church") or "").strip()
    nickname = str(data.get("nickname") or "").strip()
    user_id = str(data.get("id") or "").strip()
    pw = str(data.get("pw") or "")
    email = str(data.get("email") or "").strip()
    invite_code = str(data.get("invite_code") or "")

    if not church and not church_service.normalize_code(invite_code):
        raise HTTPException(400, detail=_CHURCH_REQUIRED)
    if len(church) > _MAX_CHURCH_LEN:
        raise HTTPException(400, detail=f"교회명은 {_MAX_CHURCH_LEN}자 이하여야 합니다.")
    if not nickname:
        raise HTTPException(400, detail="닉네임을 입력하세요.")
    if len(nickname) > _MAX_NICKNAME_LEN:
        raise HTTPException(400, detail=f"닉네임은 {_MAX_NICKNAME_LEN}자 이하여야 합니다.")
    if not _ID_RE.match(user_id):
        raise HTTPException(
            400,
            detail="ID는 영문·숫자·_·- 만 사용할 수 있으며 2~30자여야 합니다.",
        )
    if len(pw) < _MIN_PW_LEN:
        raise HTTPException(
            400, detail=f"비밀번호는 최소 {_MIN_PW_LEN}자 이상이어야 합니다."
        )
    if not _EMAIL_RE.match(email):
        raise HTTPException(
            400, detail="비밀번호 찾기를 위해 올바른 이메일 주소를 입력해주세요."
        )
    if church_signup_service.user_id_taken(user_id):
        raise HTTPException(409, detail=_ID_TAKEN)
    church, is_new = signup_church(church, invite_code)
    if is_new:
        store_church_request(church=church, user_id=user_id, nickname=nickname, email=email,
                             password_hash=auth_service.hash_password(pw))
        return pending_response()

    auth_service.create_user(user_id, church, nickname, pw, email)
    token = auth_service.create_session(user_id)
    _set_session_cookie(response, token)
    return {
        "ok": True,
        "user": {"id": user_id, "church": church, "nickname": nickname, "email": email},
    }


@router.post("/auth/login")
@limiter.limit("10/minute")
async def login(request: Request, response: Response):
    """로그인 후 세션 쿠키를 발급한다."""
    data = await request.json()
    user_id = str(data.get("id") or "").strip()
    pw = str(data.get("pw") or "")

    user = auth_service.get_user(user_id)
    ok = user is not None and auth_service.verify_password(pw, user["password_hash"])
    if not ok:
        # 새 교회 신청이 승인을 기다린다 — 비밀번호까지 맞을 때만 알린다 (틀리면 신청이 있는지 드러내지 않는다)
        if user is None and church_signup_service.password_matches(user_id, pw):
            raise HTTPException(403, detail=PENDING_APPROVAL)
        raise HTTPException(401, detail="로그인 정보가 올바르지 않습니다.")

    token = auth_service.create_session(user_id)
    _set_session_cookie(response, token)
    return {
        "ok": True,
        "user": {
            "id": user["id"],
            "church": user["church"],
            "nickname": user["nickname"],
            "email": user["email"],
        },
    }


@router.get("/auth/me")
def get_me(response: Response, session: str | None = Cookie(default=None)):
    """현재 로그인 상태를 반환한다.

    카카오로 로그인한 세션은 웹이 열릴 때마다(이 요청) 만료를 30일 뒤로 늘리고 쿠키도 다시 준다 —
    자주 쓰는 사람은 다시 로그인하지 않아도 된다.
    """
    from server.app.services import kakao_auth_service

    kakao_enabled = kakao_auth_service.is_enabled()
    if session:
        user = auth_service.get_session_user(session)
        if user:
            if user["login_method"] == "kakao" and auth_service.renew_session(session):
                _set_session_cookie(response, session)
            link = kakao_auth_service.get_link(user["id"])
            return {
                "mode": "user",
                "kakao_enabled": kakao_enabled,
                "user": {
                    "id": user["id"],
                    "church": user["church"],
                    "nickname": user["nickname"],
                    "email": user["email"],
                    "is_admin": auth_service.is_admin(user["id"]),
                    "has_password": auth_service.has_password(user["id"]),
                    "login_method": user["login_method"],
                    "kakao_linked": link is not None,
                    "kakao_nickname": link["kakao_nickname"] if link else "",
                },
            }
    return {"mode": "guest", "user": None, "kakao_enabled": kakao_enabled}


@router.put("/auth/password")
@limiter.limit("5/minute")
async def change_password(
    request: Request,
    response: Response,
    ctx: AuthContext = Depends(require_user),
    session: str | None = Cookie(default=None),
):
    """본인 비밀번호 변경 — 기존 비밀번호 확인 필요. 성공 시 다른 세션은 모두 로그아웃된다."""
    data = await request.json()
    old_pw = str(data.get("old_pw") or "")
    new_pw = str(data.get("new_pw") or "")

    if len(new_pw) < _MIN_PW_LEN:
        raise HTTPException(
            400, detail=f"비밀번호는 최소 {_MIN_PW_LEN}자 이상이어야 합니다."
        )
    if not auth_service.change_password(ctx.user_id, old_pw, new_pw):
        raise HTTPException(401, detail="현재 비밀번호가 올바르지 않습니다.")

    # 모든 세션이 삭제되었으므로 현재 요청용 세션을 새로 발급한다.
    token = auth_service.create_session(ctx.user_id)
    _set_session_cookie(response, token)
    return {"ok": True}


@router.put("/auth/email")
@limiter.limit("10/minute")
async def update_email(request: Request, ctx: AuthContext = Depends(require_user)):
    """본인 이메일 등록/변경 — 비밀번호 찾기 본인 확인용이라 비밀번호 재확인은 요구하지 않는다."""
    data = await request.json()
    email = str(data.get("email") or "").strip()
    if not _EMAIL_RE.match(email):
        raise HTTPException(400, detail="올바른 이메일 주소를 입력해주세요.")
    auth_service.set_email(ctx.user_id, email)
    return {"ok": True, "email": email}


@router.post("/auth/password-reset/request")
@limiter.limit("5/minute")
async def request_password_reset(request: Request):
    """비밀번호 찾기 요청 — 이메일이 등록되어 있으면 관리자 승인 메일을 발송한다."""
    data = await request.json()
    user_id = str(data.get("id") or "").strip()

    user = auth_service.get_user(user_id)
    if user is None:
        raise HTTPException(404, detail="등록되지 않은 아이디입니다.")
    if not user["email"]:
        raise HTTPException(
            400,
            detail="이메일 미등록으로 비밀번호 변경이 불가합니다. 이메일을 입력해주시거나, 관리자에게 문의하세요.",
        )

    token = auth_service.create_password_reset_request(user_id)
    approve_url = f"{PUBLIC_BASE_URL}/auth/admin/password-reset/{token}"
    subject = f"[PO,RR] 비밀번호 초기화 승인 요청 — {user['nickname']} ({user_id})"
    body = (
        f"{user['church']} {user['nickname']}님({user_id})이 비밀번호 초기화를 요청했습니다.\n\n"
        f"아래 링크를 열어 승인 또는 거절을 선택해주세요 (발급 후 {PASSWORD_RESET_TTL_HOURS}시간 동안만 유효합니다):\n"
        f"{approve_url}\n"
    )
    for admin_email in auth_service.list_admin_emails():
        email_service.send_email(admin_email, subject, body)

    return {
        "ok": True,
        "message": "비밀번호 초기화 요청이 접수되었습니다. 관리자 승인 후 이메일로 안내드립니다.",
    }


@router.get("/auth/admin/password-reset/{token}", response_class=HTMLResponse)
def admin_password_reset_confirm_page(token: str):
    """관리자가 이메일 링크를 클릭했을 때 보여주는 승인/거절 확인 화면."""
    req = auth_service.get_password_reset_request(token)
    if req is None:
        return _reset_html("존재하지 않거나 만료된 요청입니다.")
    if req["status"] != "pending":
        return _reset_html(f"이미 처리된 요청입니다 (상태: {req['status']}).")

    return HTMLResponse(f"""
    <html><head><meta charset="utf-8"><title>비밀번호 초기화 승인</title></head>
    <body style="font-family:sans-serif;max-width:480px;margin:60px auto;line-height:1.6;">
      <h2>비밀번호 초기화 요청</h2>
      <p><b>{req['church']} {req['nickname']}</b>님 ({req['user_id']})의 비밀번호 초기화 요청입니다.</p>
      <form method="post" action="/auth/admin/password-reset/{token}/approve" style="display:inline">
        <button type="submit" style="padding:10px 20px;background:#2563eb;color:#fff;border:none;border-radius:6px;cursor:pointer;">승인</button>
      </form>
      <form method="post" action="/auth/admin/password-reset/{token}/reject" style="display:inline;margin-left:8px">
        <button type="submit" style="padding:10px 20px;background:#fff;color:#dc2626;border:1px solid #dc2626;border-radius:6px;cursor:pointer;">거절</button>
      </form>
    </body></html>
    """)


@router.post("/auth/admin/password-reset/{token}/approve", response_class=HTMLResponse)
def admin_password_reset_approve(token: str):
    """관리자 승인 — 비밀번호를 초기화하고 임시 비밀번호를 사용자 이메일로 발송한다."""
    result = auth_service.decide_password_reset_request(token, approve=True)
    if result is None:
        return _reset_html("존재하지 않는 요청입니다.")
    if result["status"] != "approved":
        return _reset_html(f"처리할 수 없는 요청입니다 (상태: {result['status']}).")

    subject = "[PO,RR] 비밀번호가 초기화되었습니다"
    body = (
        f"{result['nickname']}님, 요청하신 비밀번호 초기화가 승인되었습니다.\n\n"
        f"임시 비밀번호: {result['temp_password']}\n\n"
        f"로그인 후 반드시 비밀번호를 변경해주세요."
    )
    email_service.send_email(result["email"], subject, body)
    return _reset_html("승인되었습니다. 임시 비밀번호를 회원 이메일로 발송했습니다.")


@router.post("/auth/admin/password-reset/{token}/reject", response_class=HTMLResponse)
def admin_password_reset_reject(token: str):
    """관리자 거절 — 사용자에게 거절 사실을 안내 메일로 발송한다."""
    result = auth_service.decide_password_reset_request(token, approve=False)
    if result is None:
        return _reset_html("존재하지 않는 요청입니다.")
    if result["status"] != "rejected":
        return _reset_html(f"처리할 수 없는 요청입니다 (상태: {result['status']}).")

    subject = "[PO,RR] 비밀번호 초기화 요청이 거절되었습니다"
    body = (
        f"{result['nickname']}님, 요청하신 비밀번호 초기화가 거절되었습니다.\n\n"
        f"자세한 사항은 관리자에게 문의해주세요."
    )
    email_service.send_email(result["email"], subject, body)
    return _reset_html("요청을 거절했습니다. 회원에게 안내 메일을 발송했습니다.")


def _reset_html(message: str) -> HTMLResponse:
    return HTMLResponse(f"""
    <html><head><meta charset="utf-8"><title>비밀번호 초기화</title></head>
    <body style="font-family:sans-serif;max-width:480px;margin:60px auto;line-height:1.6;">
      <p>{message}</p>
    </body></html>
    """)


@router.get("/auth/admin/users")
def admin_list_users(ctx: AuthContext = Depends(require_admin)):
    """관리자 전용 — 전체 회원 목록 조회."""
    return {"users": auth_service.list_users()}


@router.get("/auth/admin/church-requests")
def admin_list_church_requests(ctx: AuthContext = Depends(require_admin)):
    """관리자 전용 — 승인을 기다리는 새 교회 가입 신청 (오래된 신청부터)."""
    return {"requests": church_signup_service.list_requests()}


@router.post("/auth/admin/church-requests/{request_id}/approve")
def admin_approve_church_request(request_id: str, ctx: AuthContext = Depends(require_admin)):
    """관리자 전용 — 승인: 교회(+초대 코드)와 회원(카카오 가입이면 연동까지)을 만들고 신청을 지운다."""
    try:
        user = church_signup_service.approve(request_id)
    except LookupError:
        raise HTTPException(404, detail="없거나 이미 처리한 신청입니다.")
    except church_signup_service.ApprovalConflict as e:
        raise HTTPException(409, detail=str(e))
    return {"ok": True, "user": user}


@router.delete("/auth/admin/church-requests/{request_id}")
def admin_reject_church_request(request_id: str, ctx: AuthContext = Depends(require_admin)):
    """관리자 전용 — 거절: 신청을 지운다. 교회도 회원도 만들지 않는다."""
    if not church_signup_service.reject(request_id):
        raise HTTPException(404, detail="없거나 이미 처리한 신청입니다.")
    return {"ok": True}


@router.delete("/auth/admin/users/{user_id}")
@limiter.limit("10/minute")
def admin_delete_user(user_id: str, request: Request, ctx: AuthContext = Depends(require_admin)):
    """관리자 전용 — 회원 삭제. 관리자·슈퍼 목록의 아이디(본인도 여기 든다)는 403. 교회와 교회 자료는 남는다."""
    if auth_service.is_reserved(user_id):
        raise HTTPException(403, detail="관리자 계정은 삭제할 수 없습니다.")
    if not auth_service.delete_user(user_id):
        raise HTTPException(404, detail="존재하지 않는 회원입니다.")
    return {"ok": True}


@router.post("/auth/admin/users/{user_id}/reset-password")
@limiter.limit("10/minute")
async def admin_reset_password(
    user_id: str, request: Request, ctx: AuthContext = Depends(require_admin)
):
    """관리자 전용 — 회원 비밀번호를 초기화한다. 새 비밀번호를 지정하지 않으면 임시 비밀번호를 생성해 반환한다."""
    if not auth_service.user_id_exists(user_id):
        raise HTTPException(404, detail="존재하지 않는 회원입니다.")

    data = await request.json() if await request.body() else {}
    new_pw = str(data.get("new_pw") or "")
    temp_password: str | None = None
    if new_pw:
        if len(new_pw) < _MIN_PW_LEN:
            raise HTTPException(
                400, detail=f"비밀번호는 최소 {_MIN_PW_LEN}자 이상이어야 합니다."
            )
    else:
        new_pw = auth_service.generate_temp_password()
        temp_password = new_pw

    auth_service.set_password(user_id, new_pw)
    return {"ok": True, "temp_password": temp_password}


@router.post("/auth/logout")
def logout(response: Response, session: str | None = Cookie(default=None)):
    """세션을 삭제하고 쿠키를 지운다."""
    if session:
        auth_service.delete_session(session)
    response.delete_cookie("session")
    return {"ok": True}
