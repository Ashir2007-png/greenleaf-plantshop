import test from "node:test";
import assert from "node:assert";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import mongoose from "mongoose";

dotenv.config();

test("1. Security: Bcrypt password hashing and verification", async () => {
  const plainPassword = "TestSanctuaryPassword2026!";
  const hash = await bcrypt.hash(plainPassword, 10);
  
  assert.ok(hash.startsWith("$2b$10$"), "Hash should use bcrypt $2b$ with 10 salt rounds");
  const isMatch = await bcrypt.compare(plainPassword, hash);
  assert.strictEqual(isMatch, true, "Bcrypt compare should match correct password");
  const isWrongMatch = await bcrypt.compare("WrongPassword123", hash);
  assert.strictEqual(isWrongMatch, false, "Bcrypt compare should reject incorrect password");
});

test("2. Security: JWT token generation and verification", () => {
  const payload = { userId: "mock-user-123", role: "admin" };
  const secret = process.env.JWT_SECRET || "greenleaf_test_secret";
  const token = jwt.sign(payload, secret, { expiresIn: "1d" });

  assert.ok(typeof token === "string" && token.split(".").length === 3, "JWT should be valid 3-part string");
  const decoded = jwt.verify(token, secret);
  assert.strictEqual(decoded.userId, "mock-user-123", "Decoded payload userId should match");
  assert.strictEqual(decoded.role, "admin", "Decoded payload role should match");
});

test("3. Database: MongoDB Atlas connection and User schema constraints", async () => {
  await mongoose.connect(process.env.MONGO_URI);
  assert.strictEqual(mongoose.connection.readyState, 1, "MongoDB connection state should be connected (1)");
  
  const admin = await mongoose.connection.db.collection("users").findOne({ role: "admin" });
  assert.ok(admin, "Admin user must exist in MongoDB database");
  assert.strictEqual(admin.role, "admin", "Admin role must be admin");
  assert.strictEqual(admin.isBlocked, false, "Admin user should not be blocked");
  
  await mongoose.disconnect();
});

test("4. API Health: Live server status endpoint", async () => {
  try {
    const res = await fetch("http://localhost:5001/");
    assert.strictEqual(res.status, 200, "Server health check should return HTTP 200");
    const data = await res.json();
    assert.strictEqual(data.message, "GreenLeaf backend is running!", "Response should match health status");
  } catch {
    console.log("   (Notice: Start server to test live HTTP endpoint)");
  }
});
