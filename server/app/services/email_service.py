"""이메일 발송 서비스 — SMTP 미설정 시 발송을 건너뛰고 로그만 남긴다."""
from __future__ import annotations

import logging
import re
import smtplib
import ssl
from email.message import EmailMessage

from server.app.config import (
    SMTP_HOST,
    SMTP_PORT,
    SMTP_USER,
    SMTP_PASSWORD,
    SMTP_FROM,
    SMTP_USE_TLS,
)

logger = logging.getLogger(__name__)
_ADDRESS = re.compile(r"[^\s<>'\"(),;:]+@[^\s<>'\"(),;:]+")


def one_line(text: str) -> str:
    """줄바꿈과 이어진 공백을 띄어쓰기 하나로 — 회원이 적은 이름이 메일 제목을 깨거나 본문에 새 줄을 만들지 못하게."""
    return " ".join(text.split())


def send_email(to: str, subject: str, body: str) -> bool:
    """이메일을 보낸다. SMTP 미설정이거나 수신자가 없으면 건너뛴다. 메일 서버가 받지 않았으면 False.

    다 보낼 때까지 기다린다(메일 서버가 답하지 않으면 10초 넘게) — async 함수에서는 run_in_threadpool로 부른다.
    로그에는 받는 주소와 제목(닉네임·아이디)을 적지 않는다 — 서버 기록은 1년 남는다.
    """
    if not SMTP_HOST or not to:
        logger.warning("SMTP 미설정 또는 수신자 없음 — 이메일 발송 생략")
        return False

    sent = False
    try:
        msg = EmailMessage()
        msg["Subject"] = one_line(subject)
        msg["From"] = SMTP_FROM
        msg["To"] = to
        msg.set_content(body)
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=10) as smtp:
            if SMTP_USE_TLS:
                # context를 주지 않으면 서버 인증서를 확인하지 않는다 — 이 연결로 메일 키와 임시 비밀번호가 간다
                smtp.starttls(context=ssl.create_default_context())
            if SMTP_USER and SMTP_PASSWORD:
                smtp.login(SMTP_USER, SMTP_PASSWORD)
            smtp.send_message(msg)
            sent = True  # 받았다는 답이 왔다 — 뒤의 끊는 인사(QUIT)가 실패해도 보낸 것이다
    except Exception as exc:
        logger.error("이메일 발송 실패 — %s", _ADDRESS.sub("(주소)", f"{type(exc).__name__}: {exc}"))
    return sent
