const express = require("express");
const cors = require("cors");
const zlib = require("zlib");
const { connectDB } = require("./db");
const userRouter = require("./router");

const app = express();
const PORT = process.env.PORT || 3500;

// Fix CORS for Angular
app.use(cors());

// Native gzip compression for large JSON payloads (reduces ADCP transfer size by ~85-90%)
app.use((req, res, next) => {
  const acceptEncoding = req.headers["accept-encoding"] || "";
  if (!acceptEncoding.includes("gzip")) {
    return next();
  }
  const origJson = res.json.bind(res);
  res.json = (body) => {
    const jsonStr = JSON.stringify(body);
    if (jsonStr.length < 2048) {
      return origJson(body);
    }
    zlib.gzip(Buffer.from(jsonStr, "utf8"), (err, compressed) => {
      if (err) {
        return origJson(body);
      }
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Vary", "Accept-Encoding");
      res.end(compressed);
    });
  };
  next();
});

// Increase payload limits
app.use(express.json({ limit: "300mb" }));
app.use(express.urlencoded({ limit: "300mb", extended: true }));

// DB Connection
connectDB();

// Routes
app.use("/api", userRouter);

app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});
