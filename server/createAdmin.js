import mongoose from "mongoose";
import dotenv from "dotenv";
import User from "./models/User.js";

dotenv.config();

async function createAdmin() {
  try {
    const name = process.env.ADMIN_NAME;
    const email = process.env.ADMIN_EMAIL;
    const password = process.env.ADMIN_PASSWORD;

    if (
      !name ||
      !email ||
      !email.includes("@") ||
      !password ||
      password === "YOUR_NEW_ADMIN_PASSWORD" ||
      password.length < 12
    ) {
      console.log("Add a valid admin email and password in .env");
      return;
    }

    await mongoose.connect(process.env.MONGO_URI);

    const cleanEmail = email.trim().toLowerCase();

    const existingUser = await User.findOne({
      email: cleanEmail,
    });

    if (existingUser) {
      console.log("An account already exists with this email.");
      return;
    }

    const admin = new User({
      name: name,
      email: cleanEmail,
      password: password,
      role: "admin",
    });

    await admin.save();

    console.log("Admin account created successfully");
  } catch (error) {
    console.log("Could not create admin:", error.message);
  } finally {
    await mongoose.disconnect();
  }
}

createAdmin();
