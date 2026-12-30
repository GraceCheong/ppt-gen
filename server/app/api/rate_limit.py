"""Rate limiting — slowapi 기반, 요청한 사람의 IP별 제한."""
from __future__ import annotations

import ipaddress

from slowapi import Limiter
from slowapi.util import get_remote_address
from starlette.requests import Request

# Cloudflare가 운영 서버로 요청을 보낼 때 쓰는 주소 (https://www.cloudflare.com/ips-v4 · ips-v6, 2026-12-27 기준)
CLOUDFLARE_NETWORKS = tuple(
    ipaddress.ip_network(n)
    for n in (
        "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22",
        "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
        "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
        "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
        "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32",
        "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32",
    )
)


def _is_cloudflare(host: str) -> bool:
    try:
        addr = ipaddress.ip_address(host)
    except ValueError:
        return False
    return any(addr in net for net in CLOUDFLARE_NETWORKS)


def client_ip(request: Request) -> str:
    """요청한 사람의 IP.

    운영은 Cloudflare → Caddy → uvicorn 순서라 request.client.host가 Cloudflare 주소다.
    그 주소로 세면 여러 사람이 한 칸을 나눠 쓰고 한 사람의 요청은 여러 칸에 흩어지므로,
    Cloudflare가 넣어 주는 CF-Connecting-IP를 쓴다. 이 헤더는 누구나 넣을 수 있어
    Cloudflare 주소에서 온 요청일 때만 믿는다 (서버로 바로 온 요청은 그 주소로 센다).
    """
    peer = get_remote_address(request)
    forwarded = request.headers.get("cf-connecting-ip", "").strip()
    if forwarded and _is_cloudflare(peer):
        try:
            return str(ipaddress.ip_address(forwarded))
        except ValueError:
            pass
    return peer


def everyone(request: Request) -> str:
    """모든 요청이 한 칸을 같이 쓴다 — 서버 전체 횟수 제한 (예: FLO에 보내는 요청)."""
    return "everyone"


# key_style="endpoint" — 주소가 아니라 기능(함수)마다 센다. 기본값은 주소마다라서 /auth/admin/users/{user_id}처럼
# 주소에 변수가 있으면 회원마다 따로 세고, 여러 회원을 잇달아 지우는 것을 막지 못한다
limiter = Limiter(key_func=client_ip, key_style="endpoint")
