from .base import LOCAL_CACHE
from .development import *  # noqa: F403

DEBUG = False
HAULCAST_USE_FIXTURES = True
ALLOWED_HOSTS = ["testserver"]
CORS_ALLOWED_ORIGINS = ["http://localhost:5173"]
CACHES = {"default": LOCAL_CACHE}
