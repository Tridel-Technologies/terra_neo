const { Pool } = require("pg");

const pool = new Pool({
  database: "terra-neo-v2",
  user: "sa",
  password: "Tridel@2025",
  port: "5432",
  host: "localhost",
});

// Ensure required columns and indexes exist efficiently
const ensureLatLonColumnsExist = async () => {
  try {
    // 1. Ensure performance columns on tb_file
    await pool.query(`
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS min_date TIMESTAMPTZ;
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS max_date TIMESTAMPTZ;
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS orientation TEXT DEFAULT 'downward';
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS depth TEXT;
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS blank_space TEXT;
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS bin_interval TEXT;
      CREATE INDEX IF NOT EXISTS idx_tb_file_folder_id ON tb_file(folder_id);
    `);

    // 2. Only alter tables that actually miss lat, lon, or station_id
    const missingColsRes = await pool.query(`
      SELECT t.table_name, c.column_name
      FROM information_schema.tables t
      CROSS JOIN (VALUES ('lat'), ('lon'), ('station_id')) AS c(column_name)
      WHERE t.table_schema = 'public'
        AND t.table_name ~ '^tb_[0-9]+(_processed)?$'
        AND NOT EXISTS (
          SELECT 1 FROM information_schema.columns col
          WHERE col.table_schema = 'public'
            AND col.table_name = t.table_name
            AND col.column_name = c.column_name
        )
    `);

    for (const row of missingColsRes.rows) {
      await pool.query(
        `ALTER TABLE "${row.table_name}" ADD COLUMN IF NOT EXISTS "${row.column_name}" TEXT;`,
      );
    }
  } catch (err) {
    console.error("Migration error ensuring columns:", err.message);
  }
};

// Connect to the PostgreSQL database
const connectDB = async () => {
  try {
    const client = await pool.connect();
    console.log("Connected to PostgreSQL");
    client.release();
    await ensureLatLonColumnsExist();
  } catch (err) {
    console.error("Database connection failed:", err);
  }
};

module.exports = { pool, connectDB, ensureLatLonColumnsExist };
