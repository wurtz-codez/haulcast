from django.core.exceptions import ImproperlyConfigured

from .base import *  # noqa: F403
from .base import MIDDLEWARE, env

DEBUG = False
SECRET_KEY = env("DJANGO_SECRET_KEY")
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS")
CORS_ALLOWED_ORIGINS = env.list("DJANGO_CORS_ALLOWED_ORIGINS", default=[])
HAULCAST_USE_FIXTURES = False
if env.bool("HAULCAST_USE_FIXTURES", default=False) or any(
    env(f"HAULCAST_{kind}_PROVIDER", default="") == "fixture"
    for kind in ("GEOCODING", "ROUTING", "WEATHER")
):
    raise ImproperlyConfigured("Fixture mode is only available in development.")
if not SECRET_KEY.strip() or not ALLOWED_HOSTS or "*" in ALLOWED_HOSTS:
    raise ImproperlyConfigured("Configure a production secret and explicit allowed hosts.")

MIDDLEWARE = [
    *MIDDLEWARE,
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]
SECURE_SSL_REDIRECT = True
SECURE_HSTS_SECONDS = 3600
CSRF_COOKIE_SECURE = True
SESSION_COOKIE_SECURE = True
# Trust this header only when a controlled proxy overwrites inbound values.
if env.bool("DJANGO_TRUST_HTTPS_PROXY", default=False):
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
if any(
    env(f"HAULCAST_{kind}_PROVIDER", default="") not in ("", "disabled")
    for kind in ("GEOCODING", "ROUTING", "WEATHER")
) and not env("REDIS_URL", default=""):
    raise ImproperlyConfigured("Live production providers require shared Redis.")
