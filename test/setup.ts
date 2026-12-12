// Unit tests must never touch data/clearpath.db.
process.env.DB_PATH = ":memory:";
process.env.NO_SCHEDULER = "1";
