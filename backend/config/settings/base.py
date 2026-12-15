from pathlib import Path

import environ
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parents[2]
env = environ.Env()
environ.Env.read_env(BASE_DIR / ".env")

ROOT_URLCONF = "config.urls"
ASGI_APPLICATION = "config.asgi.application"
WSGI_APPLICATION = "config.wsgi.application"
INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "corsheaders",
    "rest_framework",
    "drf_spectacular",
    "apps.locations",
    "apps.trips",
    "apps.weather",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
]
TEMPLATES = [{"BACKEND": "django.template.backends.django.DjangoTemplates", "APP_DIRS": True}]
DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": BASE_DIR / "db.sqlite3"}}
TIME_ZONE = "UTC"
USE_TZ = True
CORS_URLS_REGEX = r"^/api/"
CORS_ALLOW_ALL_ORIGINS = False
TRIP_SNAPSHOT_TTL_SECONDS = env.int("TRIP_SNAPSHOT_TTL_SECONDS", default=1800)
if TRIP_SNAPSHOT_TTL_SECONDS < 1:
    raise ImproperlyConfigured("TRIP_SNAPSHOT_TTL_SECONDS must be positive.")

TOMTOM_API_KEY = env("TOMTOM_API_KEY", default="")
GEOAPIFY_API_KEY = env("GEOAPIFY_API_KEY", default="")
GEOCODING_CACHE_TTL_SECONDS = env.int("GEOCODING_CACHE_TTL_SECONDS", default=3600)
GEOCODING_REQUESTS_PER_SECOND = env.int("GEOCODING_REQUESTS_PER_SECOND", default=4)
GEOCODING_DAILY_LIMIT = env.int("GEOCODING_DAILY_LIMIT", default=2900)
if not 1 <= GEOCODING_REQUESTS_PER_SECOND <= 5 or not 1 <= GEOCODING_DAILY_LIMIT <= 3000:
    raise ImproperlyConfigured("Invalid Geoapify free-tier budget.")
GEOCODING_LIMIT = env.int("GEOCODING_LIMIT", default=8)
if GEOCODING_CACHE_TTL_SECONDS < 1 or not 1 <= GEOCODING_LIMIT <= 8:
    raise ImproperlyConfigured("Expected positive geocoding TTL and 1–8 results.")
HAULCAST_GEOCODING_PROVIDER = env("HAULCAST_GEOCODING_PROVIDER", default="")
HAULCAST_ROUTING_PROVIDER = env("HAULCAST_ROUTING_PROVIDER", default="")
HAULCAST_WEATHER_PROVIDER = env("HAULCAST_WEATHER_PROVIDER", default="")
if (
    HAULCAST_GEOCODING_PROVIDER not in ("", "fixture", "geoapify", "disabled")
    or HAULCAST_ROUTING_PROVIDER not in ("", "fixture", "tomtom", "disabled")
    or HAULCAST_WEATHER_PROVIDER not in ("", "fixture", "disabled")
):
    raise ImproperlyConfigured("Unsupported Haulcast provider.")

WEATHER_BATCH_SIZE = 50
WEATHER_MAX_CONCURRENCY = 3
HEATMAP_CELL_BUDGET = 200
FORECAST_CACHE_TTL_SECONDS = 900

LOCAL_CACHE = {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "LOCATION": "haulcast"}
REDIS_URL = env("REDIS_URL", default="")
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.redis.RedisCache",
        "LOCATION": REDIS_URL,
        "KEY_PREFIX": "haulcast",
        "OPTIONS": {"socket_connect_timeout": 2, "socket_timeout": 2},
    }
    if REDIS_URL
    else LOCAL_CACHE
}
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "UNAUTHENTICATED_USER": None,
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "EXCEPTION_HANDLER": "common.exceptions.handle_exception",
}
SPECTACULAR_SETTINGS = {
    "TITLE": "Haulcast API",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "ENUM_NAME_OVERRIDES": {"RiskLevel": "common.serializers.RISKS"},
}
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"json": {"()": "common.logging.JsonFormatter"}},
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "json"}},
    "loggers": {
        "httpx": {"handlers": [], "propagate": False, "level": "CRITICAL"},
        "httpcore": {"handlers": [], "propagate": False, "level": "CRITICAL"},
        "django": {"handlers": ["console"], "level": "INFO", "propagate": False},
        "common": {"handlers": ["console"], "level": "INFO", "propagate": False},
    },
}
