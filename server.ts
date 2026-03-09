import express from "express";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const db = new Database("shorty.db");

// Initialize Database
db.exec(`
  CREATE TABLE IF NOT EXISTS links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    domain TEXT NOT NULL,
    code TEXT UNIQUE NOT NULL,
    url TEXT NOT NULL,
    clicks INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API: Create Shortlink
  app.post("/api/links", (req, res) => {
    const { url, domain, customAlias } = req.body;

    if (!url) return res.status(400).json({ error: "URL is required" });

    try {
      // Anti-duplicate check (only if no custom alias is provided)
      if (!customAlias) {
        const existing = db.prepare("SELECT * FROM links WHERE url = ? AND domain = ? AND code NOT LIKE 'custom_%'").get(url, domain);
        if (existing) {
          return res.json(existing);
        }
      }

      const code = customAlias || Math.random().toString(36).substring(2, 8);
      
      // Check if code exists
      const conflict = db.prepare("SELECT id FROM links WHERE code = ?").get(code);
      if (conflict) {
        return res.status(400).json({ error: "Alias already in use" });
      }

      const stmt = db.prepare("INSERT INTO links (domain, code, url) VALUES (?, ?, ?)");
      const info = stmt.run(domain, code, url);
      
      const newLink = db.prepare("SELECT * FROM links WHERE id = ?").get(info.lastInsertRowid);
      res.json(newLink);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // API: Get All Links (Admin)
  app.get("/api/links", (req, res) => {
    const links = db.prepare("SELECT * FROM links ORDER BY created_at DESC").all();
    res.json(links);
  });

  // API: Delete Link
  app.delete("/api/links/:id", (req, res) => {
    db.prepare("DELETE FROM links WHERE id = ?").run(req.params.id);
    res.json({ success: true });
  });

  // API: Stats
  app.get("/api/stats", (req, res) => {
    const totalLinks = db.prepare("SELECT COUNT(*) as count FROM links").get() as any;
    const totalClicks = db.prepare("SELECT SUM(clicks) as count FROM links").get() as any;
    res.json({
      totalLinks: totalLinks.count,
      totalClicks: totalClicks.count || 0
    });
  });

  // API: Create via GET (as requested)
  app.get("/api/create", (req, res) => {
    const { url } = req.query;
    if (!url) return res.status(400).json({ error: "URL is required" });

    const domain = "ppg.my.id"; // Updated default
    const code = Math.random().toString(36).substring(2, 8);
    
    try {
      db.prepare("INSERT INTO links (domain, code, url) VALUES (?, ?, ?)").run(domain, code, url);
      const appUrl = process.env.APP_URL || `http://localhost:${PORT}`;
      res.json({
        short_url: `${appUrl}/${code}`
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Redirect Logic (Root Level)
  app.get("/:code", (req, res, next) => {
    const { code } = req.params;
    
    // Skip if it looks like an API call or file extension
    if (code.startsWith("api") || code.includes(".")) {
      return next();
    }

    const link = db.prepare("SELECT * FROM links WHERE code = ?").get(code) as any;

    if (link) {
      db.prepare("UPDATE links SET clicks = clicks + 1 WHERE id = ?").run(link.id);
      return res.redirect(link.url);
    }

    next();
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
