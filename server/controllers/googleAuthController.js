import * as authService from "../services/authService.js";

export async function googleAuth(req, res) {
  const result = await authService.authenticateWithGoogle({
    credential: req.body?.credential,
    accessToken: req.body?.accessToken,
    linkPassword: req.body?.linkPassword,
    password: req.body?.password,
  });
  return res.status(result.status).json(result.body);
}
