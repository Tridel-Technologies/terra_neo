const { Pool } = require("pg");

const pool = new Pool({
  // database: "terra-neo-v2",
  // user: "sa",
  // password: "Tridel@2025",
  // port: "5432",
  // host: "localhost",
  user: "tridel",
  password: "3Del@sanmar@2025",
  host: "trideltechnologiesindia.com",
  port: 5432,
  database: "db_neo",
});

// Ensure required columns and indexes exist efficiently
const ensureLatLonColumnsExist = async () => {
  try {
    // 1. Ensure performance & ADCP/Wave columns on tb_file
    await pool.query(`
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS min_date TIMESTAMPTZ;
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS max_date TIMESTAMPTZ;
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS orientation TEXT DEFAULT 'downward';
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS depth TEXT;
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS blank_space TEXT;
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS bin_interval TEXT;
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS has_wave_data BOOLEAN DEFAULT FALSE;
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS wave_burst_count INTEGER DEFAULT 0;
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS wave_height_unit TEXT DEFAULT 'm';
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS wave_period_unit TEXT DEFAULT 's';
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS wave_direction_unit TEXT DEFAULT '°';
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS wave_height_unit_to TEXT DEFAULT 'm';
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS wave_period_unit_to TEXT DEFAULT 's';
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS wave_direction_unit_to TEXT DEFAULT '°';
      ALTER TABLE tb_file ADD COLUMN IF NOT EXISTS instrument_meta JSONB;
      CREATE INDEX IF NOT EXISTS idx_tb_file_folder_id ON tb_file(folder_id);

      CREATE TABLE IF NOT EXISTS tb_wave_data (
        id SERIAL PRIMARY KEY,
        file_id INTEGER REFERENCES tb_file(id) ON DELETE CASCADE,
        datetime TIMESTAMPTZ,
        hm0 DOUBLE PRECISION,
        h3 DOUBLE PRECISION,
        h10 DOUBLE PRECISION,
        hmax DOUBLE PRECISION,
        hmean DOUBLE PRECISION,
        tp DOUBLE PRECISION,
        tm01 DOUBLE PRECISION,
        tm02 DOUBLE PRECISION,
        tz DOUBLE PRECISION,
        peak_frequency DOUBLE PRECISION,
        peak_direction DOUBLE PRECISION,
        mean_direction DOUBLE PRECISION,
        directional_spread DOUBLE PRECISION,
        mean_pressure DOUBLE PRECISION,
        water_depth DOUBLE PRECISION,
        current_speed DOUBLE PRECISION,
        current_direction DOUBLE PRECISION,
        temperature DOUBLE PRECISION,
        battery DOUBLE PRECISION,
        heading DOUBLE PRECISION,
        pitch DOUBLE PRECISION,
        roll DOUBLE PRECISION,
        sample_count INTEGER,
        is_valid BOOLEAN DEFAULT TRUE,
        error_code INTEGER DEFAULT 0,
        frequency_bins JSONB,
        energy_spectrum JSONB,
        direction_spectrum JSONB
      );
      CREATE INDEX IF NOT EXISTS idx_tb_wave_data_file_dt ON tb_wave_data(file_id, datetime);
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
