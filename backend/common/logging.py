import json
import logging
import re
from time import gmtime


class JsonFormatter(logging.Formatter):
    converter = gmtime

    def format(self, record):
        return json.dumps(
            {
                "timestamp": self.formatTime(record, "%Y-%m-%dT%H:%M:%SZ"),
                "level": record.levelname,
                "logger": record.name,
                "message": re.sub(r"\?[^\s]+", "?[redacted]", record.getMessage()),
            }
        )
