from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, Callable, Iterable

import pymysql


BASE_DIR = Path(__file__).resolve().parent
MYSQL_CONFIG_PATH = BASE_DIR / "mysql_config.json"


class DatabaseError(RuntimeError):
    pass


def config_from_env() -> dict[str, Any] | None:
    host = os.environ.get("MYSQL_HOST", "").strip()
    if not host:
        return None
    config: dict[str, Any] = {
        "host": host,
        "port": int(os.environ.get("MYSQL_PORT", "3306")),
        "user": os.environ.get("MYSQL_USER", ""),
        "password": os.environ.get("MYSQL_PASSWORD", ""),
        "database": os.environ.get("MYSQL_DATABASE", ""),
        "charset": os.environ.get("MYSQL_CHARSET", "utf8mb4"),
    }
    ca_path = os.environ.get("MYSQL_SSL_CA", "").strip()
    if ca_path:
        config["ssl"] = {"ca": ca_path}
    elif os.environ.get("MYSQL_SSL", "").lower() in {"1", "true", "yes"}:
        config["ssl"] = {}
    return config


def load_mysql_config() -> dict[str, Any]:
    env_config = config_from_env()
    if env_config is not None:
        return env_config

    if not MYSQL_CONFIG_PATH.exists():
        raise DatabaseError(f"Файл настроек MySQL не найден: {MYSQL_CONFIG_PATH}")

    with MYSQL_CONFIG_PATH.open("r", encoding="utf-8") as file:
        config = json.load(file)

    required_keys = ["host", "user", "password", "database", "port", "charset"]
    for key in required_keys:
        if key not in config:
            raise DatabaseError(f"В mysql_config.json отсутствует поле '{key}'")

    return config


def build_ssl_params(config: dict[str, Any]) -> dict[str, Any] | None:
    ssl_cfg = config.get("ssl")
    if not isinstance(ssl_cfg, dict):
        return None
    ca_path = ssl_cfg.get("ca")
    if not ca_path:
        return {"check_hostname": False}
    if not Path(ca_path).is_absolute():
        ca_path = str(BASE_DIR / ca_path)
    if not Path(ca_path).exists():
        raise DatabaseError(f"SSL-сертификат не найден: {ca_path}")
    return {"ca": ca_path, "check_hostname": False}


def connect_mysql(config: dict[str, Any], autocommit: bool):
    kwargs: dict[str, Any] = {
        "host": config["host"],
        "user": config["user"],
        "password": config["password"],
        "database": config["database"],
        "port": int(config["port"]),
        "charset": config["charset"],
        "cursorclass": pymysql.cursors.DictCursor,
        "autocommit": autocommit,
        "connect_timeout": int(config.get("connect_timeout", 15)),
        "read_timeout": int(config.get("read_timeout", 180)),
        "write_timeout": int(config.get("write_timeout", 180)),
    }
    ssl_params = build_ssl_params(config)
    if ssl_params is not None:
        kwargs["ssl"] = ssl_params
    return pymysql.connect(**kwargs)


def get_connection():
    config = load_mysql_config()
    try:
        return connect_mysql(config, autocommit=True)
    except pymysql.MySQLError as exc:
        raise DatabaseError(f"Не удалось подключиться к MySQL: {exc}") from exc


def fetch_all(query: str, params: Iterable[Any] | None = None) -> list[dict[str, Any]]:
    try:
        with get_connection() as connection:
            with connection.cursor() as cursor:
                cursor.execute(query, list(params or []))
                return cursor.fetchall()
    except pymysql.MySQLError as exc:
        raise DatabaseError(f"Ошибка запроса к MySQL: {exc}") from exc


def fetch_one(query: str, params: Iterable[Any] | None = None) -> dict[str, Any] | None:
    rows = fetch_all(query, params)
    return rows[0] if rows else None


def run_transaction(callback: Callable[[Any], Any]) -> Any:
    config = load_mysql_config()
    connection = None
    try:
        connection = connect_mysql(config, autocommit=False)
        result = callback(connection)
        connection.commit()
        return result
    except pymysql.MySQLError as exc:
        if connection is not None:
            connection.rollback()
        raise DatabaseError(f"Ошибка записи в MySQL: {exc}") from exc
    finally:
        if connection is not None:
            connection.close()
