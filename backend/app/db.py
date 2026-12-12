import os

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

pool = ConnectionPool(os.environ["DATABASE_URL"], kwargs={"autocommit": True, "row_factory": dict_row}, open=True)


def q(sql, *args):
    """Run a query, return all rows as dicts ([] for statements without results)."""
    with pool.connection() as c:
        cur = c.execute(sql, args)
        return cur.fetchall() if cur.description else []


def one(sql, *args):
    rows = q(sql, *args)
    return rows[0] if rows else None
