const fs = require("fs").promises;
const path = require("path");
const { poo, file } = require("fontawesome");
const { pool } = require("./db");
const bcrypt = require("bcrypt");
// import { promises as fs } from 'fs';
// import * as path from 'path';

const importAll = async (req, res) => {
  const { data, files, folder_name } = req.body;

  if (!files || !folder_name || !Array.isArray(data) || data.length === 0) {
    return res.status(400).json({ message: "Invalid input data" });
  }

  try {
    const timestamp = new Date();

    // Insert into tb_files table
    const result1 = await pool.query(
      `INSERT INTO tb_files (folder_name, files, timestamp)
         VALUES ($1, $2, $3) RETURNING id`,
      [folder_name, files, timestamp],
    );

    const file_id = result1.rows[0]?.id;

    if (!file_id) {
      return res.status(500).json({ message: "File insert failed" });
    }

    // Loop over the data and insert into tb_adcp_master
    for (let index = 0; index < data.length; index++) {
      const item = data[index];

      // Optional: Validate each item before insert
      if (
        !item.station_id ||
        !item.DateTime ||
        item.speed == null ||
        item.direction == null ||
        item.depth == null ||
        item.pressure == null ||
        item.battery == null
      ) {
        console.warn(`Skipping invalid row at index ${index}:`, item);
        continue;
      }

      await pool.query(
        `INSERT INTO tb_adcp_master (
          station_id, date, speed, direction, dept, pressure, battery, file_id, file_name
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          item.station_id,
          item.DateTime,
          item.speed,
          item.direction,
          item.depth,
          item.pressure,
          item.battery,
          file_id,
          item.file_name,
        ],
      );
    }

    res.status(200).json({
      message: "File and data imported successfully",
      file_id,
      rowsInserted: data.length,
    });
  } catch (error) {
    console.error("Import error:", error);
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

const getFiles = async (req, res) => {
  try {
    const result = await pool.query(`SELECT * FROM tb_folders`);
    res.status(200).json({
      data: result.rows,
    });
  } catch (error) {
    res.status(500).json({ message: `Error: ${error}` });
  }
};

const updateValues = async (req, res) => {
  const {
    file_name,
    lat,
    lon,
    high_water_level,
    unit,
    depth,
    blank_space,
    bin_interval,
  } = req.body;

  if (
    !file_name ||
    !Array.isArray(file_name) ||
    file_name.length === 0 ||
    unit.length === 0
  ) {
    return res.status(400).json({ error: "file_name (array) is required" });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Validate dynamic table identifiers
    const getTableName = (fileId, suffix = "") => {
      const id = String(fileId);

      if (!/^[a-zA-Z0-9_]+$/.test(id)) {
        throw new Error("Invalid file_id");
      }

      return `"tb_${id}${suffix}"`;
    };

    // STEP 1: Update coordinates only when values have changed
    if (lat !== undefined || lon !== undefined) {
      const fields = [];
      const values = [];

      if (lat !== undefined) {
        values.push(lat);
        fields.push(`lat = $${values.length}`);
      }

      if (lon !== undefined) {
        values.push(lon);
        fields.push(`lon = $${values.length}`);
      }

      // Skip rows where coordinates are already identical
      const conditions = [];

      if (lat !== undefined) {
        conditions.push(
          `lat IS DISTINCT FROM $${values.length - (lon !== undefined ? 1 : 0)}`,
        );
      }

      if (lon !== undefined) {
        conditions.push(`lon IS DISTINCT FROM $${values.length}`);
      }

      const updateSQL = (table) => `
        UPDATE ${table}
        SET ${fields.join(", ")}
        WHERE ${conditions.join(" OR ")}
      `;

      for (const file of file_name) {
        const table = getTableName(file.file_id);

        await client.query(updateSQL(table), values);

        // Enable this if processed records also need coordinate updates
        // await client.query(
        //   updateSQL(getTableName(file.file_id, "_processed")),
        //   values
        // );
      }
    }

    // STEP 2: Update coordinate units independently
    if (unit !== undefined && unit !== null && unit !== "") {
      if (!file_name?.length) {
        throw new Error("No file specified");
      }

      await client.query(
        `UPDATE tb_file
         SET coord_unit = $1,
             coord_unit_to = $1
         WHERE id = $2
           AND (
             coord_unit IS DISTINCT FROM $1
             OR coord_unit_to IS DISTINCT FROM $1
           )`,
        [unit, file_name[0].file_id],
      );
    }

    // STEP 3: Update high_water_level in ONE query per table (optimized to touch only changed rows)
    if (high_water_level !== undefined && high_water_level !== null) {
      if (!file_name?.length) {
        throw new Error("No file specified");
      }

      const tables = [
        getTableName(file_name[0].file_id),
        getTableName(file_name[0].file_id, "_processed"),
      ];

      for (const table of tables) {
        // Reset previous high_water_level = 1 if date doesn't match
        await client.query(
          `UPDATE ${table}
           SET high_water_level = 0
           WHERE high_water_level = 1 AND (date IS DISTINCT FROM $1)`,
          [high_water_level],
        );
        // Set new high_water_level = 1 on matching date
        await client.query(
          `UPDATE ${table}
           SET high_water_level = 1
           WHERE date = $1 AND (high_water_level IS DISTINCT FROM 1)`,
          [high_water_level],
        );
      }
    }

    // STEP 4: Update ADCP depth, blank_space, and bin_interval on tb_file
    if (
      depth !== undefined ||
      blank_space !== undefined ||
      bin_interval !== undefined
    ) {
      for (const file of file_name) {
        await client.query(
          `UPDATE tb_file
           SET depth = COALESCE($1, depth),
               blank_space = COALESCE($2, blank_space),
               bin_interval = COALESCE($3, bin_interval)
           WHERE id = $4`,
          [
            depth !== undefined && depth !== "" ? String(depth) : null,
            blank_space !== undefined && blank_space !== ""
              ? String(blank_space)
              : null,
            bin_interval !== undefined && bin_interval !== ""
              ? String(bin_interval)
              : null,
            file.file_id,
          ],
        );
      }
    }

    await client.query("COMMIT");

    res.json({
      message: "Update successful",
    });
  } catch (error) {
    await client.query("ROLLBACK");

    console.error("Error updating ADCP:", error);

    res.status(500).json({
      error: `Database error: ${error.message}`,
    });
  } finally {
    client.release();
  }
};

function formatToPgTimestamp(val) {
  if (val === null || val === undefined) return null;

  if (val instanceof Date) {
    if (isNaN(val.getTime())) return null;
    const y = val.getUTCFullYear();
    return y >= 1970 && y <= 2100 ? val.toISOString() : null;
  }

  const str = String(val)
    .replace(/^['"]+|['"]+$/g, "")
    .trim();
  if (!str) return null;

  // Never parse pure integers (e.g. 10001, serial numbers, IDs) as dates
  if (/^\d{1,7}$/.test(str)) {
    return null;
  }

  // 8-digit pure integer YYYYMMDD
  if (/^\d{8}$/.test(str)) {
    const y = parseInt(str.substring(0, 4), 10);
    const m = parseInt(str.substring(4, 6), 10) - 1;
    const d = parseInt(str.substring(6, 8), 10);
    if (y >= 1970 && y <= 2100 && m >= 0 && m <= 11 && dayValid(d, m, y)) {
      const dt = new Date(Date.UTC(y, m, d));
      return isNaN(dt.getTime()) ? null : dt.toISOString();
    }
    return null;
  }

  // dd MMM yyyy (e.g. 03 Jan 2024 18:30:00 or 31 Mar 2024 10:26:00)
  const ddMmmPattern =
    /^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/;
  const mMatch = str.match(ddMmmPattern);
  if (mMatch) {
    const day = parseInt(mMatch[1], 10);
    const monthNames = {
      jan: 0,
      feb: 1,
      mar: 2,
      apr: 3,
      may: 4,
      jun: 5,
      jul: 6,
      aug: 7,
      sep: 8,
      oct: 9,
      nov: 10,
      dec: 11,
    };
    const monthStr = mMatch[2].substring(0, 3).toLowerCase();
    const month = monthNames[monthStr];
    const year = parseInt(mMatch[3], 10);
    const hours = mMatch[4] ? parseInt(mMatch[4], 10) : 0;
    const minutes = mMatch[5] ? parseInt(mMatch[5], 10) : 0;
    const seconds = mMatch[6] ? parseInt(mMatch[6], 10) : 0;

    if (month !== undefined && year >= 1970 && year <= 2100) {
      const parsed = new Date(
        Date.UTC(year, month, day, hours, minutes, seconds),
      );
      if (!isNaN(parsed.getTime())) return parsed.toISOString();
    }
  }

  const ddMMyyyyPattern =
    /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/;
  const match = str.match(ddMMyyyyPattern);
  if (match) {
    const day = parseInt(match[1], 10);
    const month = parseInt(match[2], 10) - 1;
    const year = parseInt(match[3], 10);
    const hours = match[4] ? parseInt(match[4], 10) : 0;
    const minutes = match[5] ? parseInt(match[5], 10) : 0;
    const seconds = match[6] ? parseInt(match[6], 10) : 0;

    if (
      year >= 1970 &&
      year <= 2100 &&
      month >= 0 &&
      month <= 11 &&
      day >= 1 &&
      day <= 31
    ) {
      const parsed = new Date(
        Date.UTC(year, month, day, hours, minutes, seconds),
      );
      if (!isNaN(parsed.getTime())) {
        return parsed.toISOString();
      }
    }
  }

  const yyyyMMddPattern =
    /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/;
  const matchYyyy = str.match(yyyyMMddPattern);
  if (matchYyyy) {
    const year = parseInt(matchYyyy[1], 10);
    const month = parseInt(matchYyyy[2], 10) - 1;
    const day = parseInt(matchYyyy[3], 10);
    const hours = matchYyyy[4] ? parseInt(matchYyyy[4], 10) : 0;
    const minutes = matchYyyy[5] ? parseInt(matchYyyy[5], 10) : 0;
    const seconds = matchYyyy[6] ? parseInt(matchYyyy[6], 10) : 0;

    if (
      year >= 1970 &&
      year <= 2100 &&
      month >= 0 &&
      month <= 11 &&
      day >= 1 &&
      day <= 31
    ) {
      const parsed = new Date(
        Date.UTC(year, month, day, hours, minutes, seconds),
      );
      if (!isNaN(parsed.getTime())) {
        return parsed.toISOString();
      }
    }
  }

  const d = new Date(str);
  if (!isNaN(d.getTime())) {
    const y = d.getUTCFullYear();
    if (y >= 1970 && y <= 2100) {
      return d.toISOString();
    }
  }

  return null;
}

function dayValid(d, m, y) {
  return d >= 1 && d <= 31;
}

const isAnalogOrBinColumn = (name) => {
  if (!name) return false;
  const n = String(name).toLowerCase().trim();
  return (
    n.includes("analog") ||
    n.includes("analogue") ||
    n === "bin" ||
    /^bin(_|\d|$)/i.test(n)
  );
};

const isPlaceholderMinusNine = (val) => {
  if (val === -9 || val === "-9") return true;
  if (typeof val === "string" && val.trim() === "-9") return true;
  return false;
};

const normalizeFileRows = (rows) => {
  rows.forEach((row) => {
    if (row && typeof row === "object") {
      // Map coordinate variations to standard lat and lon
      if (
        !("lat" in row) ||
        row.lat === undefined ||
        row.lat === null ||
        row.lat === ""
      ) {
        const latAlias = Object.keys(row).find((k) =>
          /^(latitude|lat_deg|lat_dd|latdms)$/i.test(k.trim()),
        );
        if (
          latAlias &&
          row[latAlias] !== undefined &&
          row[latAlias] !== null &&
          row[latAlias] !== ""
        ) {
          row.lat = row[latAlias];
        } else if (!("lat" in row)) {
          row.lat = null;
        }
      }

      if (
        !("lon" in row) ||
        row.lon === undefined ||
        row.lon === null ||
        row.lon === ""
      ) {
        const lonAlias = Object.keys(row).find((k) =>
          /^(longitude|long|lng|lon_deg|lon_dd|londms)$/i.test(k.trim()),
        );
        if (
          lonAlias &&
          row[lonAlias] !== undefined &&
          row[lonAlias] !== null &&
          row[lonAlias] !== ""
        ) {
          row.lon = row[lonAlias];
        } else if (!("lon" in row)) {
          row.lon = null;
        }
      }

      // Convert -9 in analog or bin columns to NULL
      Object.keys(row).forEach((col) => {
        if (isAnalogOrBinColumn(col) && isPlaceholderMinusNine(row[col])) {
          row[col] = null;
        }
      });
    }
  });
};

const prepareRowsForInsert = (
  rows,
  columnsToCreate,
  fileId,
  fname,
  applyPressureScaling,
) => {
  let minDateStr = null;
  let maxDateStr = null;

  const preparedRows = rows.map((row) => {
    const values = columnsToCreate.map((col) => {
      let val = row[col];

      if (
        col === "station_id" &&
        (val === undefined || val === null || val === "")
      ) {
        val =
          row.station_id ||
          row.station ||
          row.Station ||
          row.Station_ID ||
          fname;
      }

      if (val === undefined && (col === "date" || col === "datetime")) {
        val = row.datetime || row.date;
      }

      // Default placeholder -9 to NULL for analog and bin columns
      if (isAnalogOrBinColumn(col) && isPlaceholderMinusNine(val)) {
        val = null;
      }

      if (val === undefined) {
        val = null;
      }

      if ((col === "date" || col === "datetime") && val !== null) {
        val = formatToPgTimestamp(val);
        if (val) {
          if (!minDateStr || val < minDateStr) minDateStr = val;
          if (!maxDateStr || val > maxDateStr) maxDateStr = val;
        }
      }

      if (
        applyPressureScaling &&
        col === "pressure" &&
        val !== null &&
        val !== undefined &&
        val !== ""
      ) {
        const numVal = parseFloat(val);
        if (!isNaN(numVal)) {
          val = +((numVal * 10000) / (1025.0 * 9.81)).toFixed(4);
        }
      }

      return val;
    });

    values.push(fileId);
    return values;
  });

  return { preparedRows, minDateStr, maxDateStr };
};

const batchInsertRows = async (
  client,
  targetTable,
  colNamesStr,
  colCount,
  preparedRows,
) => {
  if (preparedRows.length === 0) return;

  const batchSize = Math.max(50, Math.min(500, Math.floor(60000 / colCount)));

  for (let i = 0; i < preparedRows.length; i += batchSize) {
    const chunk = preparedRows.slice(i, i + batchSize);
    const valuePlaceholders = [];
    const flatValues = [];

    chunk.forEach((rowVals) => {
      const rowPlaceholders = [];
      for (let c = 0; c < colCount; c++) {
        flatValues.push(rowVals[c]);
        rowPlaceholders.push(`$${flatValues.length}`);
      }
      valuePlaceholders.push(`(${rowPlaceholders.join(", ")})`);
    });

    const batchInsertQuery = `
      INSERT INTO "${targetTable}" (${colNamesStr})
      VALUES ${valuePlaceholders.join(", ")}
    `;
    await client.query(batchInsertQuery, flatValues);
  }
};

const createFolderAndFile = async (req, res) => {
  const {
    folder_name,
    file_name,
    data,
    raw_data,
    unitsFrom,
    unitsTo,
    orientation,
    depth,
    blank_space,
    bin_interval,
    metadata,
  } = req.body;
  const fileOrientation = orientation === "upward" ? "upward" : "downward";
  if (!folder_name || !Array.isArray(file_name) || typeof data !== "object") {
    return res.status(400).json({ message: "Invalid input format" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // 1. Insert folder
    const folderInsertQuery = `INSERT INTO tb_folders (folder_name) VALUES($1) RETURNING id`;
    const folderResult = await client.query(folderInsertQuery, [folder_name]);

    const folderId = folderResult.rows[0]?.id;
    if (!folderId) {
      await client.query("ROLLBACK");
      return res
        .status(500)
        .json({ status: "failed", message: "Folder creation failed" });
    }

    const insertedFiles = [];

    // 2. Loop through each file and handle insertions
    for (const fname of file_name) {
      const hasProcessedData = Array.isArray(data[fname]);
      const hasSeparateRawData =
        raw_data &&
        typeof raw_data === "object" &&
        Array.isArray(raw_data[fname]);

      if (!hasProcessedData && !hasSeparateRawData) {
        continue; // Skip invalid data for this file
      }

      const fileData = hasProcessedData ? data[fname] : [];
      const rawFileData = hasSeparateRawData ? raw_data[fname] : fileData;

      // Check coordinates and clean -9 on analog/bin columns for each row
      normalizeFileRows(fileData);
      if (hasSeparateRawData) {
        normalizeFileRows(rawFileData);
      }

      // Collect all unique keys across both raw and processed rows for this file
      const allKeys = new Set();
      // Ensure lat and lon are always included for every file type
      allKeys.add("lat");
      allKeys.add("lon");

      const collectKeys = (rows) => {
        rows.forEach((row) => {
          if (row && typeof row === "object") {
            Object.keys(row).forEach((key) => {
              if (key !== "fileName" && key !== "file_id") {
                allKeys.add(key);
              }
            });
          }
        });
      };
      collectKeys(rawFileData);
      if (hasSeparateRawData) {
        collectKeys(fileData);
      }

      const combinedSampleRows = hasSeparateRawData
        ? [...rawFileData, ...fileData]
        : fileData;

      const hasAnalogColumn =
        Array.from(allKeys).some((key) => {
          const k = key.toLowerCase();
          return k.includes("analog") || k.includes("analogue");
        }) || combinedSampleRows.some((row) => row?.type === "vrs");

      if (hasAnalogColumn) {
        combinedSampleRows.forEach((row) => {
          if (row && typeof row === "object") {
            row.type = "vrs";
          }
        });
        allKeys.add("type");
      }

      let fileType = null;
      if (
        hasAnalogColumn ||
        combinedSampleRows.some((r) => r?.type === "vrs")
      ) {
        fileType = "vrs";
      } else if (combinedSampleRows.some((r) => r?.type === "awac")) {
        fileType = "awac";
      } else if (combinedSampleRows.some((r) => r?.type === "spc")) {
        fileType = "spc";
      } else if (
        combinedSampleRows.some((r) => r?.type === "arg") ||
        String(fname || "")
          .toLowerCase()
          .endsWith(".arg")
      ) {
        fileType = "arg";
      }

      const fileMeta =
        metadata && typeof metadata === "object" ? metadata[fname] : null;
      const resolvedBlankSpace =
        fileMeta?.blankSpace !== undefined &&
        fileMeta?.blankSpace !== null &&
        fileMeta?.blankSpace !== ""
          ? String(fileMeta.blankSpace)
          : blank_space !== undefined &&
              blank_space !== null &&
              blank_space !== ""
            ? String(blank_space)
            : null;
      const resolvedBinInterval =
        fileMeta?.binInterval !== undefined &&
        fileMeta?.binInterval !== null &&
        fileMeta?.binInterval !== ""
          ? String(fileMeta.binInterval)
          : bin_interval !== undefined &&
              bin_interval !== null &&
              bin_interval !== ""
            ? String(bin_interval)
            : null;
      const resolvedDepth =
        depth !== undefined && depth !== null && depth !== ""
          ? String(depth)
          : null;
      const hasWaveData = Boolean(fileMeta?.hasWaveData);
      const waveBurstCount = Number(fileMeta?.waveBurstCount || 0);

      // Insert file record
      const fileInsertQuery = `INSERT INTO tb_file (file_name, folder_id, water_level_unit, current_speed_unit, current_direction_unit, battery_unit, depth_unit, coord_unit, water_level_unit_to, current_speed_unit_to, current_direction_unit_to, battery_unit_to, depth_unit_to, coord_unit_to, type, orientation, depth, blank_space, bin_interval, has_wave_data, wave_burst_count, wave_height_unit, wave_period_unit, wave_direction_unit, wave_height_unit_to, wave_period_unit_to, wave_direction_unit_to, instrument_meta) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28) RETURNING id`;
      const fileResult = await client.query(fileInsertQuery, [
        fname,
        folderId,
        unitsTo?.waterLevel || null,
        unitsTo?.currentSpeed || null,
        unitsTo?.currentDirection || null,
        unitsTo?.battery || null,
        unitsTo?.depth || null,
        null,
        unitsTo?.waterLevel || null,
        unitsTo?.currentSpeed || null,
        unitsTo?.currentDirection || null,
        unitsTo?.battery || null,
        unitsTo?.depth || null,
        null,
        fileType,
        fileOrientation,
        resolvedDepth,
        resolvedBlankSpace,
        resolvedBinInterval,
        hasWaveData,
        waveBurstCount,
        unitsTo?.waveHeight || "m",
        unitsTo?.wavePeriod || "s",
        unitsTo?.waveDirection || "°",
        unitsTo?.waveHeight || "m",
        unitsTo?.wavePeriod || "s",
        unitsTo?.waveDirection || "°",
        fileMeta ? JSON.stringify(fileMeta) : null,
      ]);
      const fileId = fileResult.rows[0]?.id;

      if (!fileId) {
        continue;
      }

      if (rawFileData.length === 0 && fileData.length === 0) {
        insertedFiles.push({ file_name: fname, file_id: fileId });
        continue;
      }

      // Essential base columns in logical order
      const essentialCols = [
        "station_id",
        "date",
        "datetime",
        "lat",
        "lon",
        "speed",
        "direction",
        "depth",
        "pressure",
        "battery",
        "pitch",
        "roll",
        "heading",
        "temperature",
        "high_water_level",
        "type",
      ];

      const columnsToCreate = [];
      essentialCols.forEach((col) => {
        if (allKeys.has(col)) {
          columnsToCreate.push(col);
          allKeys.delete(col);
        }
      });

      // Sort remaining dynamic columns (e.g. bin_1_speed, bin_1_direction, analog, custom columns)
      const remainingCols = Array.from(allKeys).sort((a, b) => {
        const matchA = a.match(/^bin_(\d+)_(speed|direction)$/i);
        const matchB = b.match(/^bin_(\d+)_(speed|direction)$/i);
        if (matchA && matchB) {
          const numA = parseInt(matchA[1], 10);
          const numB = parseInt(matchB[1], 10);
          if (numA !== numB) return numA - numB;
          return matchA[2].toLowerCase() === "speed" ? -1 : 1;
        }
        return a.localeCompare(b);
      });

      columnsToCreate.push(...remainingCols);

      // Ensure 'date' or 'datetime' column exists in column list
      if (
        !columnsToCreate.includes("date") &&
        !columnsToCreate.includes("datetime")
      ) {
        columnsToCreate.unshift("date");
      }

      // Always guarantee lat, lon, and station_id exist in columnsToCreate
      if (!columnsToCreate.includes("lat")) columnsToCreate.push("lat");
      if (!columnsToCreate.includes("lon")) columnsToCreate.push("lon");
      if (!columnsToCreate.includes("station_id"))
        columnsToCreate.push("station_id");
      if (!columnsToCreate.includes("high_water_level"))
        columnsToCreate.push("high_water_level");

      // Inspect existing database structure before inserting
      const tableName = `tb_${fileId}`;
      const processedTableName = `tb_${fileId}_processed`;

      const tableCheck = await client.query(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1`,
        [tableName],
      );

      if (tableCheck.rows.length === 0) {
        // Create dynamic table for the file
        const colDefs = columnsToCreate
          .map((col) => {
            if (col === "date" || col === "datetime") {
              return `"${col}" TIMESTAMPTZ`;
            }
            if (col === "high_water_level") {
              return `"${col}" INTEGER DEFAULT 0`;
            }
            return `"${col}" TEXT`;
          })
          .join(", ");

        const tblCreateQuery = `
          CREATE TABLE "${tableName}" (
            id SERIAL PRIMARY KEY,
            ${colDefs},
            file_id INTEGER REFERENCES tb_file(id)
          )`;
        const tblProcessedQuery = `
          CREATE TABLE "${processedTableName}" (
            id SERIAL PRIMARY KEY,
            ${colDefs},
            file_id INTEGER REFERENCES tb_file(id)
          )`;

        await client.query(tblCreateQuery);
        await client.query(tblProcessedQuery);
      } else {
        // Table already exists: inspect existing columns and safely add any missing columns
        const existingColsRes = await client.query(
          `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
          [tableName],
        );
        const existingCols = new Set(
          existingColsRes.rows.map((r) => r.column_name.toLowerCase()),
        );

        for (const col of columnsToCreate) {
          if (!existingCols.has(col.toLowerCase())) {
            const colType =
              col === "date" || col === "datetime"
                ? "TIMESTAMPTZ"
                : col === "high_water_level"
                  ? "INTEGER DEFAULT 0"
                  : "TEXT";
            await client.query(
              `ALTER TABLE "${tableName}" ADD COLUMN IF NOT EXISTS "${col}" ${colType}`,
            );
            await client.query(
              `ALTER TABLE "${processedTableName}" ADD COLUMN IF NOT EXISTS "${col}" ${colType}`,
            );
          }
        }
      }

      // Prepare transformed rows and capture min/max date
      const insertCols = [...columnsToCreate, "file_id"];
      const colNamesStr = insertCols.map((c) => `"${c}"`).join(", ");
      const colCount = insertCols.length;

      let minDateStr = null;
      let maxDateStr = null;

      // Only apply legacy pressure->m fallback when frontend did not specify unitsFrom.waterLevel
      const shouldScalePressure = !unitsFrom?.waterLevel;

      if (hasSeparateRawData) {
        // Raw table: save raw data (with deletions and unit conversions, without QA)
        const rawPrep = prepareRowsForInsert(
          rawFileData,
          columnsToCreate,
          fileId,
          fname,
          shouldScalePressure,
        );
        await batchInsertRows(
          client,
          tableName,
          colNamesStr,
          colCount,
          rawPrep.preparedRows,
        );

        // Processed table: save the edited / after-QA data
        const procPrep = prepareRowsForInsert(
          fileData,
          columnsToCreate,
          fileId,
          fname,
          shouldScalePressure,
        );
        await batchInsertRows(
          client,
          processedTableName,
          colNamesStr,
          colCount,
          procPrep.preparedRows,
        );

        minDateStr = procPrep.minDateStr || rawPrep.minDateStr;
        maxDateStr = procPrep.maxDateStr || rawPrep.maxDateStr;
      } else {
        const procPrep = prepareRowsForInsert(
          fileData,
          columnsToCreate,
          fileId,
          fname,
          shouldScalePressure,
        );
        await batchInsertRows(
          client,
          tableName,
          colNamesStr,
          colCount,
          procPrep.preparedRows,
        );

        if (procPrep.preparedRows.length > 0) {
          // Fast C-speed clone directly into processed table in PostgreSQL
          await client.query(
            `INSERT INTO "${processedTableName}" (${colNamesStr}) SELECT ${colNamesStr} FROM "${tableName}"`,
          );
        }

        minDateStr = procPrep.minDateStr;
        maxDateStr = procPrep.maxDateStr;
      }

      if (rawFileData.length > 0 || fileData.length > 0) {
        // Create indexes on date for ultra-fast range queries
        await client.query(
          `CREATE INDEX IF NOT EXISTS "idx_${tableName}_date" ON "${tableName}" ("date")`,
        );
        await client.query(
          `CREATE INDEX IF NOT EXISTS "idx_${processedTableName}_date" ON "${processedTableName}" ("date")`,
        );

        // Cache min_date and max_date on tb_file
        if (minDateStr || maxDateStr) {
          await client.query(
            `UPDATE tb_file SET min_date = $1, max_date = $2 WHERE id = $3`,
            [minDateStr, maxDateStr, fileId],
          );
        }
      }

      insertedFiles.push({ file_name: fname, file_id: fileId });
    }

    await client.query("COMMIT");

    return res.status(200).json({
      status: "Success",
      message: "Folder, files, and data inserted successfully",
      folder_id: folderId,
      files: insertedFiles,
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Error:", error);
    return res.status(500).json({
      status: "failed",
      message: error.message || "Unexpected error occurred",
    });
  } finally {
    client.release();
  }
};

// login page api
//get the count of the users
const getUser = async (req, res) => {
  try {
    const result = await pool.query("SELECT COUNT(*) FROM user_tb");
    res.json(result.rows);
  } catch (err) {
    res.status(500).send(err.message);
  }
};

//check for the matches
const checkusername = async (req, res) => {
  const { user_name, email_id } = req.body;
  try {
    const result = await pool.query(
      "SELECT COUNT(*) AS count FROM user_tb WHERE user_name = $1",
      [user_name],
    );
    const email_result = await pool.query(
      "SELECT COUNT(*) AS count FROM user_tb WHERE email_id = $1",
      [email_id],
    );
    res.json({
      usernameExists: result.rows[0].count > 0,
      emailExists: email_result.rows[0].count > 0,
    });
  } catch (error) {
    console.error("Error in checkUsername:", error);
    res.status(500).json({ message: "Error checking username." });
  }
};

//Add the user
const signup = async (req, res) => {
  const { user_name, password, email_id } = req.body;
  console.log("Incoming user:", req.body);
  const encrypt_password = await bcrypt.hash(password, 10);

  try {
    await pool.query(
      "INSERT INTO user_tb (user_name,password,email_id) VALUES ($1, $2, $3)",
      [user_name, encrypt_password, email_id],
    );
    res.status(201).send("User added");
  } catch (err) {
    res.status(500).send(err.message);
  }
};

//check the username and password to access
const loginUser = async (req, res) => {
  const { user_name, password } = req.body;
  console.log("Attempting login for:", user_name);

  try {
    const result = await pool.query(
      "SELECT * FROM user_tb WHERE user_name = $1",
      [user_name],
    );

    if (result.rows.length === 0) {
      console.log("No user found");
      return res.status(401).json({ message: "User not found" });
    }

    const user = result.rows[0];
    console.log("Found user:", user.user_name);

    // ✅ Use bcrypt to compare hashed password
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid password" });
    }
    console.log("Login successful");
    res.status(200).json({ message: "Login successful", user });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ error: error.message });
  }
};

//check the username and email exists

const forget_password = async (req, res) => {
  const { user_name, email_id } = req.body;

  try {
    // Check if username exists
    const userResult = await pool.query(
      "SELECT * FROM user_tb WHERE user_name = $1",
      [user_name],
    );

    if (userResult.rows.length === 0) {
      return res.json({ valid: false, reason: "username" });
    }

    // Check if email matches the found user
    const emailMatch = userResult.rows.find((u) => u.email_id === email_id);
    if (!emailMatch) {
      return res.json({ valid: false, reason: "email" });
    }

    res.json({ valid: true });
  } catch (err) {
    console.error("Forget password error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

//change the password

const change_password = async (req, res) => {
  const { user_name, newPassword } = req.body;
  const encrypt_password = await bcrypt.hash(newPassword, 10);

  console.log("res", req.body);
  try {
    await pool.query("UPDATE user_tb SET password = $1 WHERE user_name = $2", [
      encrypt_password,
      user_name,
    ]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).send(err.message);
  }
};

const addNewRow = async (req, res) => {
  const { speed, direction, tide, pressure, timestamp, file_id, bin_number } =
    req.body;
  const rawDate = timestamp || req.body.date || req.body.datetime;
  if (!file_id || !rawDate) {
    return res
      .status(400)
      .json({ success: false, message: "file_id and timestamp are required" });
  }

  const client = await pool.connect();
  try {
    const procTable = `tb_${file_id}_processed`;

    // 1. Fetch columns of tb_${file_id}_processed
    const colsRes = await client.query(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
      [procTable],
    );
    if (!colsRes.rows.length) {
      client.release();
      return res
        .status(404)
        .json({ success: false, message: `Table ${procTable} not found` });
    }
    const existingCols = new Set(
      colsRes.rows.map((r) => r.column_name.toLowerCase()),
    );

    // 2. Fetch sample row to copy defaults from (station_id, battery, lat, lon, depth, etc.)
    const sampleRes = await client.query(
      `SELECT * FROM "${procTable}" ORDER BY id DESC LIMIT 1`,
    );
    const sample = sampleRes.rows[0] || {};

    const targetBin = bin_number ? parseInt(bin_number, 10) : 1;
    const insertObj = {};

    // Station ID
    if (existingCols.has("station_id"))
      insertObj["station_id"] = sample.station_id || "";

    // Date / Datetime / Timestamp
    const formattedDate = formatToPgTimestamp(rawDate);
    if (existingCols.has("date")) insertObj["date"] = formattedDate;
    if (existingCols.has("datetime")) insertObj["datetime"] = formattedDate;
    if (existingCols.has("timestamp")) insertObj["timestamp"] = formattedDate;
    if (existingCols.has("time")) {
      insertObj["time"] =
        req.body.time ||
        (formattedDate ? formattedDate.split("T")[1]?.split(".")[0] : "");
    }

    // File ID
    if (existingCols.has("file_id")) insertObj["file_id"] = file_id;
    // Lat / Lon
    if (existingCols.has("lat")) insertObj["lat"] = sample.lat ?? null;
    if (existingCols.has("lon")) insertObj["lon"] = sample.lon ?? null;
    // Battery
    if (existingCols.has("battery"))
      insertObj["battery"] = sample.battery ?? null;
    // Depth
    if (existingCols.has("depth")) insertObj["depth"] = sample.depth ?? null;
    // High water level
    if (existingCols.has("high_water_level")) insertObj["high_water_level"] = 0;

    // Type: inherit from request, prior sample row, or tb_file
    let fileType = null;
    try {
      const fileRes = await client.query(
        `SELECT type FROM tb_file WHERE id = $1`,
        [file_id],
      );
      fileType = fileRes.rows[0]?.type || null;
    } catch (e) {
      console.warn("Could not fetch file type from tb_file:", e.message);
    }
    const rowType = req.body.type || sample.type || fileType || null;
    if (existingCols.has("type") && rowType) {
      insertObj["type"] = rowType;
    }

    // Tide / Pressure / Water Level
    const wlBody = req.body.water_level;
    if (
      wlBody !== undefined &&
      wlBody !== null &&
      wlBody !== "" &&
      !isNaN(wlBody) &&
      existingCols.has("water_level")
    ) {
      insertObj["water_level"] = parseFloat(wlBody);
    }

    const tideVal =
      tide !== undefined && tide !== null && tide !== "" && !isNaN(tide)
        ? parseFloat(tide)
        : pressure !== undefined &&
            pressure !== null &&
            pressure !== "" &&
            !isNaN(pressure)
          ? parseFloat(pressure)
          : null;

    if (tideVal !== null) {
      if (
        existingCols.has("pressure") &&
        (pressure !== undefined || !existingCols.has("water_level"))
      )
        insertObj["pressure"] = tideVal;
      else if (existingCols.has("tide")) insertObj["tide"] = tideVal;
      else if (
        existingCols.has("water_level") &&
        insertObj["water_level"] === undefined
      )
        insertObj["water_level"] = tideVal;
    }

    const binSpeedKey = `bin_${targetBin}_speed`;
    const binDirKey = `bin_${targetBin}_direction`;

    const rawSpeed =
      speed !== undefined && speed !== null && speed !== "" && !isNaN(speed)
        ? parseFloat(speed)
        : req.body[binSpeedKey] !== undefined &&
            req.body[binSpeedKey] !== null &&
            req.body[binSpeedKey] !== "" &&
            !isNaN(req.body[binSpeedKey])
          ? parseFloat(req.body[binSpeedKey])
          : null;

    const rawDir =
      direction !== undefined &&
      direction !== null &&
      direction !== "" &&
      !isNaN(direction)
        ? parseFloat(direction)
        : req.body[binDirKey] !== undefined &&
            req.body[binDirKey] !== null &&
            req.body[binDirKey] !== "" &&
            !isNaN(req.body[binDirKey])
          ? parseFloat(req.body[binDirKey])
          : null;

    if (rawSpeed !== null) {
      if (existingCols.has(binSpeedKey.toLowerCase())) {
        insertObj[binSpeedKey] = rawSpeed;
      } else if (existingCols.has("speed")) {
        insertObj["speed"] = rawSpeed;
      }
    }

    if (rawDir !== null) {
      if (existingCols.has(binDirKey.toLowerCase())) {
        insertObj[binDirKey] = rawDir;
      } else if (existingCols.has("direction")) {
        insertObj["direction"] = rawDir;
      }
    }

    // If row-based bin column exists, set bin
    if (existingCols.has("bin")) insertObj["bin"] = targetBin;
    else if (existingCols.has("bin_number"))
      insertObj["bin_number"] = targetBin;

    // CRITICAL REQUIREMENT: Set all other bin columns in the database table to NULL
    for (const c of existingCols) {
      const match =
        c.match(/^bin_(\d+)_(speed|direction|spd|dir)$/i) ||
        c.match(/^(speed|direction)_bin_?(\d+)$/i);
      if (match) {
        const b = parseInt(match[1] || match[2], 10);
        if (b !== targetBin) {
          insertObj[c] = null;
        }
      }
    }

    // Safety: ensure only existing columns are inserted
    for (const k of Object.keys(insertObj)) {
      if (!existingCols.has(k.toLowerCase())) {
        delete insertObj[k];
      }
    }

    const cols = Object.keys(insertObj);
    const placeholders = cols.map((_, i) => `$${i + 1}`);
    const values = cols.map((c) => {
      if (
        (c === "date" || c === "datetime" || c === "timestamp") &&
        insertObj[c]
      ) {
        return formatToPgTimestamp(insertObj[c]);
      }
      return insertObj[c] != null ? String(insertObj[c]) : null;
    });

    const insertQuery = `INSERT INTO "${procTable}" (${cols.map((c) => `"${c}"`).join(", ")}) VALUES (${placeholders.join(", ")}) RETURNING *`;
    const insertRes = await client.query(insertQuery, values);
    const createdRow = insertRes.rows[0];

    await client.query(`UPDATE tb_file SET is_processed = true WHERE id = $1`, [
      file_id,
    ]);
    client.release();

    return res.status(200).json({
      success: true,
      message: "Row added successfully",
      data: createdRow,
    });
  } catch (error) {
    client.release();
    console.error("Error in addNewRow:", error);
    return res
      .status(500)
      .json({ success: false, message: `Error: ${error.message}` });
  }
};

const updateData = async (req, res) => {
  try {
    const updatePayload = req.body;

    if (!Array.isArray(updatePayload) || updatePayload.length === 0) {
      return res.status(400).json({
        success: false,
        message:
          "Invalid payload. Expected an array of objects with id and updated values.",
      });
    }

    const file_id = updatePayload[0]?.file_id;
    if (!file_id) {
      return res
        .status(400)
        .json({ success: false, message: "file_id is required" });
    }

    const client = await pool.connect();
    try {
      const procTable = `tb_${file_id}_processed`;

      // 1. Fetch all columns of tb_${file_id}_processed
      const colsRes = await client.query(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
        [procTable],
      );
      if (!colsRes.rows.length) {
        client.release();
        return res
          .status(404)
          .json({ success: false, message: `Table ${procTable} not found` });
      }
      const existingCols = new Set(
        colsRes.rows.map((r) => r.column_name.toLowerCase()),
      );

      let totalUpdated = 0;
      const updatedRows = [];

      for (const item of updatePayload) {
        const { id } = item;
        if (!id) continue;

        const targetBin = item.bin_number
          ? parseInt(item.bin_number, 10)
          : item.bin
            ? parseInt(item.bin, 10)
            : 1;
        const updateObj = {};

        // 1. Pressure / Tide / Water level (only if provided and valid)
        if (
          item.water_level !== undefined &&
          item.water_level !== null &&
          item.water_level !== "" &&
          !isNaN(item.water_level) &&
          existingCols.has("water_level")
        ) {
          updateObj["water_level"] = parseFloat(item.water_level);
        }

        if (
          item.pressure !== undefined &&
          item.pressure !== null &&
          item.pressure !== "" &&
          !isNaN(item.pressure)
        ) {
          const prs = parseFloat(item.pressure);
          if (existingCols.has("pressure")) updateObj["pressure"] = prs;
          else if (existingCols.has("tide")) updateObj["tide"] = prs;
          else if (
            existingCols.has("water_level") &&
            updateObj["water_level"] === undefined
          )
            updateObj["water_level"] = prs;
        }

        // 2. Bin-specific Speed & Direction mapping (only for targetBin)
        const binSpeedKey = `bin_${targetBin}_speed`;
        const binDirKey = `bin_${targetBin}_direction`;

        const speedVal =
          item.speed !== undefined &&
          item.speed !== null &&
          item.speed !== "" &&
          !isNaN(item.speed)
            ? parseFloat(item.speed)
            : item[binSpeedKey] !== undefined &&
                item[binSpeedKey] !== null &&
                item[binSpeedKey] !== "" &&
                !isNaN(item[binSpeedKey])
              ? parseFloat(item[binSpeedKey])
              : null;

        const dirVal =
          item.direction !== undefined &&
          item.direction !== null &&
          item.direction !== "" &&
          !isNaN(item.direction)
            ? parseFloat(item.direction)
            : item[binDirKey] !== undefined &&
                item[binDirKey] !== null &&
                item[binDirKey] !== "" &&
                !isNaN(item[binDirKey])
              ? parseFloat(item[binDirKey])
              : null;

        if (speedVal !== null) {
          if (existingCols.has(binSpeedKey.toLowerCase())) {
            updateObj[binSpeedKey] = speedVal;
          } else if (existingCols.has("speed")) {
            updateObj["speed"] = speedVal;
          }
        }

        if (dirVal !== null) {
          if (existingCols.has(binDirKey.toLowerCase())) {
            updateObj[binDirKey] = dirVal;
          } else if (existingCols.has("direction")) {
            updateObj["direction"] = dirVal;
          }
        }

        // 3. Date / datetime handling (only if explicitly edited)
        if (item.date || item.datetime || item.timestamp) {
          const dtVal = item.date || item.datetime || item.timestamp;
          const formattedDt = formatToPgTimestamp(dtVal);
          if (formattedDt) {
            if (existingCols.has("date")) updateObj["date"] = formattedDt;
            if (existingCols.has("datetime"))
              updateObj["datetime"] = formattedDt;
            if (existingCols.has("timestamp"))
              updateObj["timestamp"] = formattedDt;
          }
        }

        // STRICT SAFETY: Do NOT allow ANY other bin columns in updateObj!
        for (const col of Object.keys(updateObj)) {
          const m =
            col.match(/^bin_(\d+)_(speed|direction|spd|dir)$/i) ||
            col.match(/^(speed|direction)_bin_?(\d+)$/i);
          if (m) {
            const bNum = parseInt(m[1] || m[2], 10);
            if (bNum !== targetBin) {
              delete updateObj[col]; // Never touch other bins!
            }
          }
        }

        // Safety: ensure only existing columns are in updateObj
        for (const k of Object.keys(updateObj)) {
          if (!existingCols.has(k.toLowerCase())) {
            delete updateObj[k];
          }
        }

        const setClauses = [];
        const values = [];
        let paramIndex = 1;

        Object.entries(updateObj).forEach(([col, val]) => {
          setClauses.push(`"${col}" = $${paramIndex}`);
          values.push(val != null ? String(val) : null);
          paramIndex++;
        });

        if (setClauses.length > 0) {
          values.push(id);
          const updateQ = `UPDATE "${procTable}" SET ${setClauses.join(", ")} WHERE id = $${paramIndex} RETURNING *`;
          const resUp = await client.query(updateQ, values);
          if (resUp.rows.length > 0) {
            updatedRows.push(resUp.rows[0]);
            totalUpdated += 1;
          }
        }
      }

      await client.query(
        `UPDATE tb_file SET is_processed = true WHERE id = $1`,
        [file_id],
      );
      client.release();

      return res.status(200).json({
        success: true,
        message: `Successfully updated ${totalUpdated} records`,
        data: updatedRows,
      });
    } catch (innerErr) {
      client.release();
      throw innerErr;
    }
  } catch (error) {
    console.error("Error in updateData:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update data",
      error: error.message,
    });
  }
};

const tableColumnOrderCache = new Map();

const getTableOrderCol = async (tableName) => {
  if (tableColumnOrderCache.has(tableName)) {
    return tableColumnOrderCache.get(tableName);
  }
  const tblCheck = await pool.query(
    `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
    [tableName],
  );

  if (tblCheck.rows.length === 0) {
    tableColumnOrderCache.set(tableName, null);
    return null;
  }

  const colNames = tblCheck.rows.map((r) => r.column_name.toLowerCase());
  const orderCol = colNames.includes("date")
    ? "tp.date"
    : colNames.includes("datetime")
      ? "tp.datetime"
      : "tp.id";

  tableColumnOrderCache.set(tableName, orderCol);
  return orderCol;
};

const getDataByFolderIdAndFileName = async (req, res) => {
  const { file_id } = req.params;
  try {
    const rawTable = `tb_${file_id}`;
    const orderCol = await getTableOrderCol(rawTable);

    if (!orderCol) {
      return res.status(200).json([]);
    }

    const result = await pool.query(
      `SELECT
         tp.*,
         COALESCE(tp.station_id, tf.file_name) AS station_id,
         tf.file_name,
         tf.water_level_unit, tf.current_speed_unit, tf.current_direction_unit,
         tf.battery_unit, tf.depth_unit, tf.coord_unit, tf.water_level_unit_to, tf.current_speed_unit_to,
         tf.current_direction_unit_to, tf.battery_unit_to, tf.depth_unit_to, tf.coord_unit_to,
         tf.type
       FROM
         "${rawTable}" tp
       JOIN
         tb_file tf ON tf.id = tp.file_id
       ORDER BY
         ${orderCol} ASC`,
    );
    res.status(200).json(result.rows);
  } catch (err) {
    console.error("Fetch error:", err);
    res
      .status(500)
      .json({ message: "Error fetching data", error: err.message });
  }
};

const getProcessedDataByFileId = async (req, res) => {
  const { file_id } = req.params;
  try {
    const procTable = `tb_${file_id}_processed`;
    const orderCol = await getTableOrderCol(procTable);

    if (!orderCol) {
      return res.status(200).json([]);
    }

    const result = await pool.query(
      `SELECT
         tp.*,
         COALESCE(tp.station_id, tf.file_name) AS station_id,
         tf.file_name,
         tf.water_level_unit, tf.current_speed_unit, tf.current_direction_unit,
         tf.battery_unit, tf.depth_unit, tf.coord_unit, tf.water_level_unit_to, tf.current_speed_unit_to,
         tf.current_direction_unit_to, tf.battery_unit_to, tf.depth_unit_to, tf.coord_unit_to,
         tf.type
       FROM
         "${procTable}" tp
       JOIN
         tb_file tf ON tf.id = tp.file_id
       ORDER BY
         ${orderCol} ASC`,
    );
    res.status(200).json(result.rows);
  } catch (err) {
    console.error("Fetch error:", err);
    res
      .status(500)
      .json({ message: "Error fetching data", error: err.message });
  }
};

// const getFoldersWithFiles = async (req, res) => {
//   try {
//     const query = `
//       SELECT
//         f.id AS folder_id,
//         f.folder_name,
//         fi.id AS file_id,
//         fi.file_name,
//         fi.is_processed,
//         fi.water_level_unit,
//         fi.current_speed_unit,
//         fi.current_direction_unit,
//         fi.battery_unit,
//         fi.depth_unit,
//         fi.coord_unit,
//         fi.water_level_unit_to,
//         fi.current_speed_unit_to,
//         fi.current_direction_unit_to,
//         fi.battery_unit_to,
//         fi.depth_unit_to,
//         fi.coord_unit_to,
//         MAX(tp.date) AS max_date,
//         MIN(tp.date) AS min_date
//       FROM
//         tb_folders f
//       JOIN
//         tb_file fi ON fi.folder_id = f.id
//       JOIN
//         tb_${f.id} tp ON tp.file_id = fi.id
//       ORDER BY
//         f.id DESC
//     `;
//     const result = await pool.query(query);
//     const foldersMap = {};
//     result.rows.forEach((row) => {
//       if (!foldersMap[row.folder_id]) {
//         foldersMap[row.folder_id] = {
//           folder_id: row.folder_id,
//           folder_name: row.folder_name,
//           files: [],
//         };
//       }
//       if (row.file_id) {
//         foldersMap[row.folder_id].files.push({
//           file_id: row.file_id,
//           file_name: row.file_name,
//           is_processed: row.is_processed,
//           water_level_unit: row.water_level_unit,
//           current_speed_unit: row.current_speed_unit,
//           current_direction_unit: row.current_direction_unit,
//           battery_unit: row.battery_unit,
//           depth_unit: row.depth_unit,
//           coord_unit: row.coord_unit,
//           water_level_unit_to: row.water_level_unit_to,
//           current_speed_unit_to: row.current_speed_unit_to,
//           current_direction_unit_to: row.current_direction_unit_to,
//           battery_unit_to: row.battery_unit_to,
//           depth_unit_to: row.depth_unit_to,
//           coord_unit_to: row.coord_unit_to,
//           max_date: row.max_date,
//           min_date: row.min_date,
//         });
//       }
//     });
//     const foldersWithFiles = Object.values(foldersMap).sort(
//       (a, b) => b.folder_id - a.folder_id
//     );
//     res.status(200).json({ data: foldersWithFiles });
//   } catch (error) {
//     res.status(500).json({ message: `Error: ${error.message}` });
//   }
// };
const getFoldersWithFiles = async (req, res) => {
  try {
    // 1️⃣ Fetch all folders and their files with precalculated min/max dates
    const baseQuery = `
      SELECT
        f.id AS folder_id,
        f.folder_name,
        fi.id AS file_id,
        fi.file_name,
        fi.is_processed,
        fi.water_level_unit,
        fi.current_speed_unit,
        fi.current_direction_unit,
        fi.battery_unit,
        fi.depth_unit,
        fi.coord_unit,
        fi.water_level_unit_to,
        fi.current_speed_unit_to,
        fi.current_direction_unit_to,
        fi.battery_unit_to,
        fi.depth_unit_to,
        fi.coord_unit_to,
        fi.type,
        fi.orientation,
        fi.depth,
        fi.blank_space,
        fi.bin_interval,
        fi.has_wave_data,
        fi.wave_burst_count,
        fi.wave_height_unit,
        fi.wave_period_unit,
        fi.wave_direction_unit,
        fi.wave_height_unit_to,
        fi.wave_period_unit_to,
        fi.wave_direction_unit_to,
        fi.instrument_meta,
        fi.min_date,
        fi.max_date
      FROM tb_folders f
      JOIN tb_file fi ON fi.folder_id = f.id
      ORDER BY f.id DESC
    `;

    const result = await pool.query(baseQuery);
    const foldersMap = {};
    const pendingFallbackQueries = [];

    result.rows.forEach((row) => {
      const folderId = row.folder_id;
      if (!foldersMap[folderId]) {
        foldersMap[folderId] = {
          folder_id: folderId,
          folder_name: row.folder_name,
          files: [],
        };
      }

      const fileObj = {
        folder_id: row.folder_id,
        folder_name: row.folder_name,
        file_id: row.file_id,
        file_name: row.file_name,
        is_processed: row.is_processed,
        water_level_unit: row.water_level_unit,
        current_speed_unit: row.current_speed_unit,
        current_direction_unit: row.current_direction_unit,
        battery_unit: row.battery_unit,
        depth_unit: row.depth_unit,
        coord_unit: row.coord_unit,
        water_level_unit_to: row.water_level_unit_to,
        current_speed_unit_to: row.current_speed_unit_to,
        current_direction_unit_to: row.current_direction_unit_to,
        battery_unit_to: row.battery_unit_to,
        depth_unit_to: row.depth_unit_to,
        coord_unit_to: row.coord_unit_to,
        type: row.type,
        orientation: row.orientation || "downward",
        depth: row.depth || null,
        blank_space: row.blank_space || null,
        bin_interval: row.bin_interval || null,
        has_wave_data: Boolean(row.has_wave_data),
        wave_burst_count: row.wave_burst_count || 0,
        wave_height_unit: row.wave_height_unit || "m",
        wave_period_unit: row.wave_period_unit || "s",
        wave_direction_unit: row.wave_direction_unit || "°",
        wave_height_unit_to: row.wave_height_unit_to || "m",
        wave_period_unit_to: row.wave_period_unit_to || "s",
        wave_direction_unit_to: row.wave_direction_unit_to || "°",
        instrument_meta: row.instrument_meta || null,
        min_date: row.min_date,
        max_date: row.max_date,
      };

      foldersMap[folderId].files.push(fileObj);

      // In case min_date was not cached yet (e.g. newly imported legacy file)
      if (!row.min_date && row.file_id) {
        pendingFallbackQueries.push(async () => {
          try {
            const dateQuery = `
              SELECT
                MIN(date) AS min_date,
                MAX(date) AS max_date
              FROM "tb_${row.file_id}"
              WHERE file_id = $1
            `;
            const dateRes = await pool.query(dateQuery, [row.file_id]);
            if (dateRes.rows.length > 0) {
              fileObj.min_date = dateRes.rows[0].min_date;
              fileObj.max_date = dateRes.rows[0].max_date;
              await pool.query(
                `UPDATE tb_file SET min_date = $1, max_date = $2 WHERE id = $3`,
                [fileObj.min_date, fileObj.max_date, row.file_id],
              );
            }
          } catch (err) {
            console.warn(`⚠️ Skipping tb_${row.file_id}: ${err.message}`);
          }
        });
      }
    });

    if (pendingFallbackQueries.length > 0) {
      await Promise.all(pendingFallbackQueries.map((fn) => fn()));
    }

    const foldersWithFiles = Object.values(foldersMap).sort(
      (a, b) => b.folder_id - a.folder_id,
    );

    res.status(200).json({ data: foldersWithFiles });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: `Error: ${error.message}` });
  }
};

const getAllFoldersWithFiles = async (req, res) => {
  try {
    const query = `
      SELECT
        f.id AS folder_id,
        f.folder_name,
        fi.id AS file_id,
        fi.file_name,
        fi.is_processed,
        fi.water_level_unit,
        fi.current_speed_unit,
        fi.current_direction_unit,
        fi.battery_unit,
        fi.depth_unit,
        fi.coord_unit,
        fi.water_level_unit_to,
        fi.current_speed_unit_to,
        fi.current_direction_unit_to,
        fi.battery_unit_to,
        fi.depth_unit_to,
        fi.coord_unit_to,
        fi.type,
        fi.orientation,
        fi.depth,
        fi.blank_space,
        fi.bin_interval,
        fi.has_wave_data,
        fi.wave_burst_count,
        fi.wave_height_unit,
        fi.wave_period_unit,
        fi.wave_direction_unit,
        fi.wave_height_unit_to,
        fi.wave_period_unit_to,
        fi.wave_direction_unit_to,
        fi.instrument_meta,
        fi.min_date,
        fi.max_date
      FROM
        tb_folders f
      LEFT JOIN
        tb_file fi ON fi.folder_id = f.id
      ORDER BY
        f.id DESC
    `;
    const result = await pool.query(query);
    const foldersMap = {};
    result.rows.forEach((row) => {
      if (!foldersMap[row.folder_id]) {
        foldersMap[row.folder_id] = {
          folder_id: row.folder_id,
          folder_name: row.folder_name,
          files: [],
        };
      }
      if (row.file_id) {
        foldersMap[row.folder_id].files.push({
          file_id: row.file_id,
          file_name: row.file_name,
          is_processed: row.is_processed,
          water_level_unit: row.water_level_unit,
          current_speed_unit: row.current_speed_unit,
          current_direction_unit: row.current_direction_unit,
          battery_unit: row.battery_unit,
          depth_unit: row.depth_unit,
          coord_unit: row.coord_unit,
          water_level_unit_to: row.water_level_unit_to,
          current_speed_unit_to: row.current_speed_unit_to,
          current_direction_unit_to: row.current_direction_unit_to,
          battery_unit_to: row.battery_unit_to,
          depth_unit_to: row.depth_unit_to,
          coord_unit_to: row.coord_unit_to,
          type: row.type,
          orientation: row.orientation || "downward",
          depth: row.depth || null,
          blank_space: row.blank_space || null,
          bin_interval: row.bin_interval || null,
          has_wave_data: Boolean(row.has_wave_data),
          wave_burst_count: row.wave_burst_count || 0,
          wave_height_unit: row.wave_height_unit || "m",
          wave_period_unit: row.wave_period_unit || "s",
          wave_direction_unit: row.wave_direction_unit || "°",
          wave_height_unit_to: row.wave_height_unit_to || "m",
          wave_period_unit_to: row.wave_period_unit_to || "s",
          wave_direction_unit_to: row.wave_direction_unit_to || "°",
          instrument_meta: row.instrument_meta || null,
          min_date: row.min_date,
          max_date: row.max_date,
        });
      }
    });
    const foldersWithFiles = Object.values(foldersMap).sort(
      (a, b) => b.folder_id - a.folder_id,
    );
    res.status(200).json({ data: foldersWithFiles });
  } catch (error) {
    res.status(500).json({ message: `Error: ${error.message}` });
  }
};

const changeFolder = async (req, res) => {
  const { file_id, folder_id } = req.body;

  if (!file_id || !folder_id) {
    return res
      .status(400)
      .json({ message: "file_id and folder_id are required." });
  }

  try {
    // Check if file exists
    const checkFile = await pool.query("SELECT * FROM tb_file WHERE id = $1", [
      file_id,
    ]);

    if (checkFile.rows.length === 0) {
      return res.status(404).json({ message: "File not found." });
    }

    // Update folder_id
    await pool.query("UPDATE tb_file SET folder_id = $1 WHERE id = $2", [
      folder_id,
      file_id,
    ]);

    res.status(200).json({ message: "File moved successfully." });
  } catch (err) {
    console.error("Error moving file:", err);
    res.status(500).json({ message: "Server error." });
  }
};

const createFolder = async (req, res) => {
  const { folder_name } = req.body;

  if (!folder_name) {
    return res.status(400).json({ message: "Folder name is required" });
  }

  try {
    const insertQuery = `INSERT INTO tb_folders (folder_name) VALUES ($1) RETURNING *`;
    const result = await pool.query(insertQuery, [folder_name]);

    res
      .status(201)
      .json({ message: "Folder created successfully", folder: result.rows[0] });
  } catch (err) {
    console.error("Error adding folder:", err);
    res.status(500).json({ message: "Internal server error" });
  }
};

const checkLicenseValidity = async (
  filePath = "C:/Apache24/conf/license.json",
) => {
  try {
    // Check if file exists
    try {
      await fs.access(filePath);
    } catch {
      console.warn("License file not found");
      return { valid: false, pendingDays: 0 };
    }

    // Read and parse file
    const fileContent = await fs.readFile(filePath, "utf-8");
    const licenseData = JSON.parse(fileContent);

    const validTill = new Date(licenseData.validTill);
    const currentTime = new Date();

    if (isNaN(validTill.getTime())) {
      console.warn("Invalid date in license file");
      return { valid: false, pendingDays: 0 };
    }

    const pendingTime = validTill.getTime() - currentTime.getTime();
    const pendingDays = Math.max(
      0,
      Math.ceil(pendingTime / (1000 * 60 * 60 * 24)),
    );

    return {
      valid: currentTime <= validTill,
      pendingDays,
    };
  } catch (error) {
    console.error("Error reading or parsing license file:", error);
    return { valid: false, pendingDays: 0 };
  }
};

const checkLicenseValidityHandler = async (req, res) => {
  try {
    // const result = await checkLicenseValidity();
    const result = {
      valid: true,
      pendingDays: 30,
    };
    res.status(200).json({ message: "Success", result });
  } catch (error) {
    console.error("Error checking license validity:", error);
    res.status(500).json({
      message: error.message,
      result: { valid: false, pendingDays: 0 },
    });
  }
};

const updateToUnits = async (req, res) => {
  const { file_id, unitKey, unitValue } = req.body;

  if (!file_id || !unitKey || !unitValue) {
    return res
      .status(400)
      .json({ message: "file_id, unitKey, and unitValue are required." });
  }

  const UNIT_KEY_TO_COLUMN = {
    waterLevel: "water_level_unit_to",
    currentSpeed: "current_speed_unit_to",
    currentDirection: "current_direction_unit_to",
    battery: "battery_unit_to",
    depth: "depth_unit_to",
    latandlong: "coord_unit_to",
    waveHeight: "wave_height_unit_to",
    wavePeriod: "wave_period_unit_to",
    waveDirection: "wave_direction_unit_to",
  };

  const dbColumn = UNIT_KEY_TO_COLUMN[unitKey];

  if (!dbColumn) {
    return res.status(400).json({
      message: "Invalid unitKey.",
      validUnitKeys: Object.keys(UNIT_KEY_TO_COLUMN),
    });
  }

  try {
    const fileCheck = await pool.query("SELECT 1 FROM tb_file WHERE id = $1", [
      file_id,
    ]);

    if (fileCheck.rows.length === 0) {
      return res.status(404).json({ message: "File not found." });
    }

    await pool.query(`UPDATE tb_file SET ${dbColumn} = $1 WHERE id = $2`, [
      unitValue,
      file_id,
    ]);

    return res.status(200).json({
      success: true,
      message: "Unit updated successfully",
      data: { file_id, unitKey, unitValue },
    });
  } catch (err) {
    console.error("Database error:", err);
    return res.status(500).json({
      message: "Internal server error",
      error: process.env.NODE_ENV === "development" ? err.message : undefined,
    });
  }
};

const getFileBinsHandler = async (req, res) => {
  const { file_id } = req.params;
  try {
    const rawTable = `tb_${file_id}`;
    const tableCheck = await pool.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1`,
      [rawTable],
    );
    if (tableCheck.rows.length === 0) {
      return res.status(404).json({ error: "File data not found", bins: [] });
    }

    const colsRes = await pool.query(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
      [rawTable],
    );
    const cols = colsRes.rows.map((r) => r.column_name.toLowerCase());
    const binSet = new Set();

    // Check for column-based bins
    for (const c of cols) {
      const match = c.match(
        /^(?:bin_?(\d+)(?:_(?:speed|direction|spd|dir))?|(?:speed|direction|spd|dir)_?bin_?(\d+)|(?:speed|direction)#(\d+)|(?:speed|direction)_(\d+))$/i,
      );
      if (match) {
        const n = parseInt(match[1] || match[2] || match[3] || match[4], 10);
        if (!isNaN(n) && n > 0) binSet.add(n);
      }
    }

    // Check for row-based bins
    if (cols.includes("bin") || cols.includes("bin_number")) {
      const binCol = cols.includes("bin") ? "bin" : "bin_number";
      const binRows = await pool.query(
        `SELECT DISTINCT "${binCol}"::integer AS bin_num FROM "${rawTable}" WHERE "${binCol}" IS NOT NULL AND "${binCol}"::text ~ '^[0-9]+$' ORDER BY bin_num ASC`,
      );
      for (const r of binRows.rows) {
        if (r.bin_num > 0) binSet.add(r.bin_num);
      }
    }

    // Fallback: if table has speed or direction, bin 1 exists
    if (
      binSet.size === 0 &&
      (cols.includes("speed") || cols.includes("direction"))
    ) {
      binSet.add(1);
    }

    const sortedBins = Array.from(binSet).sort((a, b) => a - b);
    return res.status(200).json({ file_id: Number(file_id), bins: sortedBins });
  } catch (err) {
    console.error("Error fetching file bins:", err);
    return res.status(500).json({ error: err.message, bins: [] });
  }
};

const processFileHandler = async (req, res) => {
  const { file_id, selected_bins, percentage_flow } = req.body;

  if (!file_id) {
    return res.status(400).json({ error: "file_id is required" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const rawTable = `tb_${file_id}`;
    const procTable = `tb_${file_id}_processed`;

    // 1. Verify raw table exists
    const tableCheck = await client.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1`,
      [rawTable],
    );
    if (tableCheck.rows.length === 0) {
      await client.query("ROLLBACK");
      return res
        .status(404)
        .json({ error: `Raw data table ${rawTable} not found` });
    }

    // 2. Ensure processed table exists
    const procCheck = await client.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1`,
      [procTable],
    );
    if (procCheck.rows.length === 0) {
      await client.query(
        `CREATE TABLE "${procTable}" (LIKE "${rawTable}" INCLUDING ALL)`,
      );
      await client.query(
        `INSERT INTO "${procTable}" SELECT * FROM "${rawTable}"`,
      );
    }

    // 3. Inspect columns of raw and proc table in ONE single query
    const colsRes = await client.query(
      `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ($1, $2)`,
      [rawTable, procTable],
    );
    const existingCols = new Set();
    const procCols = new Set();
    colsRes.rows.forEach((r) => {
      const col = r.column_name.toLowerCase();
      if (r.table_name === rawTable) existingCols.add(col);
      else if (r.table_name === procTable) procCols.add(col);
    });

    // 4. Ensure any columns from raw exist in processed (only alter if truly missing)
    for (const c of existingCols) {
      if (!procCols.has(c)) {
        await client.query(
          `ALTER TABLE "${procTable}" ADD COLUMN IF NOT EXISTS "${c}" TEXT`,
        );
      }
    }

    // 5. Normalize selected bins
    const binsToProcess =
      Array.isArray(selected_bins) && selected_bins.length > 0
        ? selected_bins
            .map((b) => parseInt(b, 10))
            .filter((b) => !isNaN(b) && b > 0)
        : [];

    const isRowBased =
      existingCols.has("bin") || existingCols.has("bin_number");

    // Percentage flow factor: default 100% (1.0)
    let flowPercent = 100;
    if (
      percentage_flow !== undefined &&
      percentage_flow !== null &&
      percentage_flow !== ""
    ) {
      const parsed = parseFloat(percentage_flow);
      if (!isNaN(parsed) && parsed > 0) {
        flowPercent = parsed;
      }
    }
    const flowFactor = flowPercent / 100.0;

    if (binsToProcess.length > 0) {
      if (isRowBased) {
        const binCol = existingCols.has("bin") ? "bin" : "bin_number";
        // Re-copy raw data for the target bins
        await client.query(
          `DELETE FROM "${procTable}" WHERE "${binCol}"::integer = ANY($1::int[])`,
          [binsToProcess],
        );
        await client.query(
          `INSERT INTO "${procTable}" SELECT * FROM "${rawTable}" WHERE "${binCol}"::integer = ANY($1::int[])`,
          [binsToProcess],
        );

        if (flowFactor !== 1.0 && existingCols.has("speed")) {
          await client.query(
            `UPDATE "${procTable}"
             SET "speed" = CASE 
               WHEN "speed" IS NOT NULL AND "speed" ~ '^-?[0-9]+(\\.[0-9]+)?$'
               THEN ROUND(("speed"::numeric * $1), 4)::text
               ELSE "speed"
             END
             WHERE "${binCol}"::integer = ANY($2::int[])`,
            [flowFactor, binsToProcess],
          );
        }
      } else {
        // Column-based: update selected bin speed columns scaled from raw
        const updateSets = [];
        for (const b of binsToProcess) {
          const speedCols = [
            `bin_${b}_speed`,
            `bin_${b}_spd`,
            `speed_bin${b}`,
            `speed_bin_${b}`,
            `speed#${b}`,
            `speed_${b}`,
          ];
          for (const col of speedCols) {
            if (existingCols.has(col)) {
              if (flowFactor !== 1.0) {
                updateSets.push(`"${col}" = CASE 
                  WHEN r."${col}" IS NOT NULL AND r."${col}" ~ '^-?[0-9]+(\\.[0-9]+)?$'
                  THEN ROUND((r."${col}"::numeric * ${flowFactor}), 4)::text 
                  ELSE r."${col}" 
                END`);
              } else {
                updateSets.push(`"${col}" = r."${col}"`);
              }
            }
          }

          // Directions should match raw
          const dirCols = [
            `bin_${b}_direction`,
            `bin_${b}_dir`,
            `direction_bin${b}`,
            `direction_bin_${b}`,
            `direction#${b}`,
            `direction_${b}`,
          ];
          for (const col of dirCols) {
            if (existingCols.has(col)) {
              updateSets.push(`"${col}" = r."${col}"`);
            }
          }

          if (b === 1) {
            if (existingCols.has("speed")) {
              if (flowFactor !== 1.0) {
                updateSets.push(`"speed" = CASE 
                  WHEN r."speed" IS NOT NULL AND r."speed" ~ '^-?[0-9]+(\\.[0-9]+)?$'
                  THEN ROUND((r."speed"::numeric * ${flowFactor}), 4)::text 
                  ELSE r."speed" 
                END`);
              } else {
                updateSets.push(`"speed" = r."speed"`);
              }
            }
            if (existingCols.has("direction")) {
              updateSets.push(`"direction" = r."direction"`);
            }
          }
        }

        if (updateSets.length > 0) {
          const updateQuery = `
            UPDATE "${procTable}" p
            SET ${updateSets.join(", ")}
            FROM "${rawTable}" r
            WHERE p.id = r.id
          `;
          await client.query(updateQuery);
        }
      }
    } else {
      // Process all
      await client.query(`DELETE FROM "${procTable}"`);
      await client.query(
        `INSERT INTO "${procTable}" SELECT * FROM "${rawTable}"`,
      );
      if (flowFactor !== 1.0) {
        const speedUpdateSets = [];
        for (const col of existingCols) {
          if (/speed|spd/i.test(col)) {
            speedUpdateSets.push(`"${col}" = CASE 
              WHEN "${col}" IS NOT NULL AND "${col}" ~ '^-?[0-9]+(\\.[0-9]+)?$'
              THEN ROUND(("${col}"::numeric * ${flowFactor}), 4)::text 
              ELSE "${col}" 
            END`);
          }
        }
        if (speedUpdateSets.length > 0) {
          await client.query(
            `UPDATE "${procTable}" SET ${speedUpdateSets.join(", ")}`,
          );
        }
      }
    }

    // 6. Update is_processed in tb_file
    await client.query(`UPDATE tb_file SET is_processed = true WHERE id = $1`, [
      file_id,
    ]);

    await client.query("COMMIT");

    return res.status(200).json({
      success: true,
      message: `Percentage flow (${flowPercent}%) processed successfully for ${binsToProcess.length ? "bins " + binsToProcess.join(", ") : "all bins"}`,
      file_id,
      processed_bins: binsToProcess,
      percentage_flow: flowPercent,
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Processing error:", error);
    return res
      .status(500)
      .json({ error: `Processing error: ${error.message}` });
  } finally {
    client.release();
  }
};

const saveWaveData = async (req, res) => {
  const payload = Array.isArray(req.body?.files)
    ? req.body.files
    : req.body?.file_id
      ? [req.body]
      : [];

  if (payload.length === 0) {
    return res
      .status(400)
      .json({ message: "files or file_id with wave_data is required" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const cols = [
      "file_id",
      "datetime",
      "hm0",
      "h3",
      "h10",
      "hmax",
      "hmean",
      "tp",
      "tm01",
      "tm02",
      "tz",
      "peak_frequency",
      "peak_direction",
      "mean_direction",
      "directional_spread",
      "mean_pressure",
      "water_depth",
      "current_speed",
      "current_direction",
      "temperature",
      "battery",
      "heading",
      "pitch",
      "roll",
      "sample_count",
      "is_valid",
      "error_code",
      "frequency_bins",
      "energy_spectrum",
      "direction_spectrum",
    ];
    const colNamesStr = cols.map((c) => `"${c}"`).join(", ");

    for (const item of payload) {
      const fileId = Number(item.file_id);
      const rows = Array.isArray(item.wave_data) ? item.wave_data : [];
      if (!fileId || rows.length === 0) continue;

      await client.query(`DELETE FROM tb_wave_data WHERE file_id = $1`, [
        fileId,
      ]);

      const prepared = rows.map((r) => [
        fileId,
        formatToPgTimestamp(r.datetime || r.date),
        r.hm0 ?? null,
        r.h3 ?? null,
        r.h10 ?? null,
        r.hmax ?? null,
        r.hmean ?? null,
        r.tp ?? null,
        r.tm01 ?? null,
        r.tm02 ?? null,
        r.tz ?? null,
        r.peak_frequency ?? null,
        r.peak_direction ?? null,
        r.mean_direction ?? null,
        r.directional_spread ?? null,
        r.mean_pressure ?? null,
        r.water_depth ?? null,
        r.current_speed ?? null,
        r.current_direction ?? null,
        r.temperature ?? null,
        r.battery ?? null,
        r.heading ?? null,
        r.pitch ?? null,
        r.roll ?? null,
        r.sample_count ?? 0,
        r.is_valid !== false,
        r.error_code ?? 0,
        r.frequency_bins ? JSON.stringify(r.frequency_bins) : null,
        r.energy_spectrum ? JSON.stringify(r.energy_spectrum) : null,
        r.direction_spectrum ? JSON.stringify(r.direction_spectrum) : null,
      ]);

      await batchInsertRows(
        client,
        "tb_wave_data",
        colNamesStr,
        cols.length,
        prepared,
      );

      await client.query(
        `UPDATE tb_file SET has_wave_data = true, wave_burst_count = $1 WHERE id = $2`,
        [rows.length, fileId],
      );
    }

    await client.query("COMMIT");
    return res.status(200).json({
      success: true,
      message: "Wave data saved successfully",
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("saveWaveData error:", error);
    return res
      .status(500)
      .json({ message: `Error saving wave data: ${error.message}` });
  } finally {
    client.release();
  }
};

const getWaveDataByFileId = async (req, res) => {
  const fileId = Number(req.params.file_id);
  if (!fileId) {
    return res.status(400).json({ message: "Valid file_id is required" });
  }

  try {
    const fileRes = await pool.query(
      `SELECT id, file_name, has_wave_data, wave_burst_count, wave_height_unit, wave_period_unit, wave_direction_unit, wave_height_unit_to, wave_period_unit_to, wave_direction_unit_to, instrument_meta, orientation, depth, blank_space, bin_interval FROM tb_file WHERE id = $1`,
      [fileId],
    );
    if (fileRes.rows.length === 0) {
      return res.status(404).json({ message: "File not found" });
    }

    const waveRes = await pool.query(
      `SELECT * FROM tb_wave_data WHERE file_id = $1 ORDER BY datetime ASC, id ASC`,
      [fileId],
    );

    return res.status(200).json({
      success: true,
      meta: fileRes.rows[0],
      data: waveRes.rows,
    });
  } catch (error) {
    console.error("getWaveDataByFileId error:", error);
    return res
      .status(500)
      .json({ message: `Error fetching wave data: ${error.message}` });
  }
};

module.exports = {
  importAll,
  getFiles,
  getDataByFolderIdAndFileName,
  updateValues,
  createFolderAndFile,
  getFoldersWithFiles,
  getUser,
  loginUser,
  signup,
  forget_password,
  change_password,
  checkusername,

  addNewRow,
  updateData,
  getProcessedDataByFileId,

  changeFolder,
  createFolder,
  checkLicenseValidityHandler,
  updateToUnits,
  getAllFoldersWithFiles,
  getFileBinsHandler,
  processFileHandler,
  saveWaveData,
  getWaveDataByFileId,
};
