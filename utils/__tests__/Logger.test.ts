import { redactSensitiveString, redactUrlForLog, sanitizeLogArg } from "../Logger";

test("Logger sanitizes pairingToken, sessionToken, qrToken, pinCode, inline Bearer, JSON, and URLs", () => {
  const obj = sanitizeLogArg({
    user: "alice",
    pairingToken: "v1",
    sessionToken: "v2",
    qrToken: "v3",
    pinCode: "123456",
  }) as Record<string, unknown>;
  expect(obj.user).toBe("alice");
  expect(obj.pairingToken).toBe("[REDACTED]");
  expect(obj.sessionToken).toBe("[REDACTED]");
  expect(obj.qrToken).toBe("[REDACTED]");
  expect(obj.pinCode).toBe("[REDACTED]");
  expect(redactSensitiveString("Bearer abc123xyz")).toBe("Bearer [REDACTED]");
  expect(
    redactSensitiveString(JSON.stringify({ pairingToken: "p1", sessionToken: "s2", ok: "yes" }))
  ).toBe('{"pairingToken":"[REDACTED]","sessionToken":"[REDACTED]","ok":"yes"}');
  expect(redactUrlForLog("https://tv.example.org/orion/api/play")).toBe(
    "https://tv.example.org/[REDACTED_MEDIA_PATH]"
  );
});
