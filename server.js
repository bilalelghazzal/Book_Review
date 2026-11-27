const express = require("express");
const mongoose = require("mongoose");
const path = require("path");
const crypto = require("crypto");
const { promisify } = require("util");
const Book = require("./models/Book");
const User = require("./models/User");

const app = express();
const PORT = process.env.PORT || 3000;
const MONGO_URI = process.env.MONGO_URI;
const SESSION_SECRET = process.env.SESSION_SECRET;
const scrypt = promisify(crypto.scrypt);
let mongoConnection;

async function connectToDatabase() {
  if (mongoose.connection.readyState === 1) return;
  if (!MONGO_URI) throw new Error("MONGO_URI n'est pas configurée.");
  if (!mongoConnection) {
    mongoConnection = mongoose.connect(MONGO_URI).catch((error) => {
      mongoConnection = null;
      throw error;
    });
  }
  await mongoConnection;
}

function sessionFromRequest(req) {
  const rawCookie = req.headers.cookie || "";
  const token = rawCookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("session="))
    ?.slice("session=".length);
  if (!token || !SESSION_SECRET) return null;
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) return null;
  const expected = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(encoded)
    .digest();
  let actual;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (
    actual.length !== expected.length ||
    !crypto.timingSafeEqual(actual, expected)
  )
    return null;
  try {
    const payload = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    );
    return payload.exp > Date.now() && payload.userId ? payload : null;
  } catch {
    return null;
  }
}

function setSessionCookie(res, token, maxAge) {
  const secure =
    process.env.NODE_ENV === "production" || process.env.VERCEL
      ? "; Secure"
      : "";
  res.setHeader(
    "Set-Cookie",
    `session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`,
  );
}

async function hashPassword(
  password,
  salt = crypto.randomBytes(16).toString("hex"),
) {
  const hash = await scrypt(password, salt, 64);
  return { hash: hash.toString("hex"), salt };
}

function createSessionCookie(user, res) {
  const payload = {
    userId: user._id.toString(),
    username: user.username,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(encoded)
    .digest("base64url");
  setSessionCookie(res, `${encoded}.${signature}`, 7 * 24 * 60 * 60);
}

app.use(express.json({ limit: "5mb" }));

app.get("/login", (req, res) =>
  res.sendFile(path.join(__dirname, "login.html")),
);
app.get("/", (req, res) => res.redirect("/login"));
app.get("/app", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.use(express.static(path.join(__dirname, "public")));

app.use("/api", async (req, res, next) => {
  if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
    return res
      .status(503)
      .json({
        message: "SESSION_SECRET doit contenir au moins 32 caractères.",
      });
  }
  try {
    await connectToDatabase();
    next();
  } catch (error) {
    console.error("Erreur de connexion MongoDB :", error.message);
    res
      .status(503)
      .json({ message: "Base de données indisponible ou mal configurée." });
  }
});

app.post("/api/auth/register", async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (
      typeof username !== "string" ||
      typeof password !== "string" ||
      username.trim().length < 2 ||
      username.trim().length > 64 ||
      password.length < 8 ||
      password.length > 256
    ) {
      return res
        .status(400)
        .json({
          message:
            "Nom d'utilisateur invalide ou mot de passe trop court (8 caractères minimum).",
        });
    }
    const normalizedUsername = username.trim();
    if (await User.findOne({ username: normalizedUsername })) {
      return res
        .status(409)
        .json({ message: "Ce nom d'utilisateur est déjà pris." });
    }
    const credentials = await hashPassword(password);
    const user = await new User({
      username: normalizedUsername,
      password: credentials.hash,
      passwordSalt: credentials.salt,
    }).save();
    createSessionCookie(user, res);
    res
      .status(201)
      .json({ message: "Compte créé avec succès !", username: user.username });
  } catch (error) {
    if (error.code === 11000)
      return res
        .status(409)
        .json({ message: "Ce nom d'utilisateur est déjà pris." });
    res.status(400).json({ message: "Impossible de créer ce compte." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (typeof username !== "string" || typeof password !== "string") {
      return res
        .status(400)
        .json({ message: "Nom d'utilisateur et mot de passe requis." });
    }
    const user = await User.findOne({ username: username.trim() }).select(
      "+password +passwordSalt",
    );
    if (!user)
      return res
        .status(401)
        .json({ message: "Nom d'utilisateur ou mot de passe incorrect." });
    let validPassword = false;
    if (user.passwordSalt) {
      const candidate = await hashPassword(password, user.passwordSalt);
      validPassword = crypto.timingSafeEqual(
        Buffer.from(candidate.hash, "hex"),
        Buffer.from(user.password, "hex"),
      );
    } else {
      // Migre les comptes historiques qui stockaient le mot de passe en clair.
      validPassword = user.password === password;
      if (validPassword) {
        const credentials = await hashPassword(password);
        user.password = credentials.hash;
        user.passwordSalt = credentials.salt;
        await user.save();
      }
    }
    if (!validPassword)
      return res
        .status(401)
        .json({ message: "Nom d'utilisateur ou mot de passe incorrect." });
    createSessionCookie(user, res);
    res.json({ message: "Connexion réussie !", username: user.username });
  } catch (error) {
    console.error("Erreur d'authentification :", error.message);
    res.status(500).json({ message: "Erreur serveur." });
  }
});

app.post("/api/auth/logout", (req, res) => {
  setSessionCookie(res, "", 0);
  res.json({ message: "Déconnexion réussie." });
});

app.get("/api/auth/me", (req, res) => {
  const session = sessionFromRequest(req);
  if (!session) return res.status(401).json({ message: "Non connecté." });
  res.json({ username: session.username });
});

function requireAuth(req, res, next) {
  const session = sessionFromRequest(req);
  if (!session) return res.status(401).json({ message: "Connexion requise." });
  req.userId = session.userId;
  next();
}

function bookFields(body = {}) {
  const allowed = [
    "title",
    "author",
    "genre",
    "rating",
    "status",
    "review",
    "coverUrl",
    "coverImage",
    "finishedDate",
  ];
  return Object.fromEntries(
    allowed
      .filter((key) => body[key] !== undefined)
      .map((key) => [key, body[key]]),
  );
}

app.get("/api/books", requireAuth, async (req, res) => {
  try {
    res.json(await Book.find({ ownerId: req.userId }).sort({ createdAt: -1 }));
  } catch (error) {
    res.status(500).json({ message: "Erreur serveur." });
  }
});

app.post("/api/books", requireAuth, async (req, res) => {
  try {
    const book = await new Book({
      ...bookFields(req.body),
      ownerId: req.userId,
    }).save();
    res.status(201).json(book);
  } catch (error) {
    res.status(400).json({ message: "Données invalides." });
  }
});

app.put("/api/books/:id", requireAuth, async (req, res) => {
  try {
    const updated = await Book.findOneAndUpdate(
      { _id: req.params.id, ownerId: req.userId },
      bookFields(req.body),
      { new: true, runValidators: true },
    );
    if (!updated) return res.status(404).json({ message: "Livre non trouvé." });
    res.json(updated);
  } catch (error) {
    res.status(400).json({ message: "Données de mise à jour invalides." });
  }
});

app.delete("/api/books/:id", requireAuth, async (req, res) => {
  try {
    const deleted = await Book.findOneAndDelete({
      _id: req.params.id,
      ownerId: req.userId,
    });
    if (!deleted) return res.status(404).json({ message: "Livre non trouvé." });
    res.json({ message: "Livre supprimé." });
  } catch (error) {
    res.status(400).json({ message: "Identifiant invalide." });
  }
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`Serveur démarré sur le port ${PORT}`));
}

module.exports = app;
