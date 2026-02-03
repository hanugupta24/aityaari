import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { readFileSync, existsSync } from "fs";
import { resolve } from "path";

// Force Node.js runtime (firebase-admin is Node-only)
export const runtime = "nodejs";

// Lazy-load firebase-admin to avoid bundling/INTERNAL errors in Next.js
function getAdmin() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("firebase-admin") as typeof import("firebase-admin");
}

const CONTINUE_URL =
  process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
  "https://www.aityaari.com";

function getFirebaseAdmin() {
  const admin = getAdmin();
  if (admin.apps.length > 0) {
    return admin.app();
  }

  // Option 1: Load from JSON file (e.g. FIREBASE_SERVICE_ACCOUNT_PATH=./firebase-service-account.json)
  const credPath =
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
  if (credPath) {
    const absolutePath = resolve(process.cwd(), credPath);
    if (existsSync(absolutePath)) {
      try {
        const raw = JSON.parse(
          readFileSync(absolutePath, "utf-8")
        ) as { project_id?: string; client_email?: string; private_key?: string };
        if (raw.project_id && raw.client_email && raw.private_key) {
          admin.initializeApp({
            credential: admin.credential.cert({
              projectId: raw.project_id,
              clientEmail: raw.client_email,
              privateKey: raw.private_key,
            }),
          });
          return admin.app();
        }
      } catch (e) {
        console.error("Firebase Admin: failed to load service account file:", e);
      }
    }
  }

  // Option 2: Use env vars (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY)
  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error(
      "Missing Firebase Admin config. Either: (1) Set FIREBASE_SERVICE_ACCOUNT_PATH to the path of your service account JSON (e.g. ./firebase-service-account.json), or (2) Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY in .env.local (get them from Firebase Console → Project settings → Service accounts → Generate new private key)."
    );
  }

  admin.initializeApp({
    credential: admin.credential.cert({
      projectId,
      clientEmail,
      privateKey,
    }),
  });
  return admin.app();
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email =
      typeof body?.email === "string" ? body.email.trim() : null;
    const continueUrl =
      typeof body?.continueUrl === "string"
        ? body.continueUrl.trim()
        : CONTINUE_URL;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { success: false, message: "Valid email is required." },
        { status: 400 }
      );
    }

    const smtpHost = process.env.SMTP_HOST;
    const smtpPort = process.env.SMTP_PORT;
    const smtpUser = process.env.SMTP_USER;
    const smtpPassword = process.env.SMTP_PASSWORD;

    if (!smtpHost || !smtpUser || !smtpPassword) {
      console.error("SMTP config missing: SMTP_HOST, SMTP_USER, SMTP_PASSWORD");
      return NextResponse.json(
        { success: false, message: "Email service is not configured." },
        { status: 500 }
      );
    }

    const app = getFirebaseAdmin();
    const auth = getAdmin().auth(app);
    const verificationLink = await auth.generateEmailVerificationLink(email, {
      url: continueUrl,
      handleCodeInApp: false,
    });

    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: parseInt(String(smtpPort), 10) || 465,
      secure: true,
      auth: {
        user: smtpUser,
        pass: smtpPassword,
      },
    });

    const siteName = "Aityaari";
    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Verify your email - ${siteName}</title>
</head>
<body style="margin:0; padding:0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f5f5f5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f5f5f5; padding: 24px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 520px; background: #ffffff; border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,0.08);">
          <tr>
            <td style="padding: 32px 24px; text-align: center; border-bottom: 1px solid #eee;">
              <h1 style="margin: 0; font-size: 22px; color: #111;">${siteName}</h1>
              <p style="margin: 8px 0 0; font-size: 14px; color: #666;">Verify your email address</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 24px;">
              <p style="margin: 0 0 16px; font-size: 16px; color: #333; line-height: 1.5;">Hello,</p>
              <p style="margin: 0 0 24px; font-size: 16px; color: #333; line-height: 1.5;">Thanks for signing up. Please verify your email by clicking the button below.</p>
              <p style="margin: 0 0 24px; text-align: center;">
                <a href="${verificationLink}" style="display: inline-block; padding: 14px 28px; background: #2563eb; color: #ffffff !important; text-decoration: none; font-size: 16px; font-weight: 600; border-radius: 6px;">Verify email</a>
              </p>
              <p style="margin: 0; font-size: 14px; color: #666; line-height: 1.5;">If the button doesn't work, copy and paste this link into your browser:</p>
              <p style="margin: 8px 0 0; word-break: break-all; font-size: 13px; color: #2563eb;">${verificationLink}</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 16px 24px; text-align: center; border-top: 1px solid #eee;">
              <p style="margin: 0; font-size: 12px; color: #999;">You received this email because an account was created for ${email} on ${siteName}.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;

    await transporter.sendMail({
      from: `"${siteName}" <${smtpUser}>`,
      to: email,
      subject: `Verify your email - ${siteName}`,
      text: `Verify your email by opening this link in your browser: ${verificationLink}`,
      html,
    });

    return NextResponse.json({
      success: true,
      message: "Verification email sent.",
    });
  } catch (error: unknown) {
    console.error("send-verification-email error:", error);
    const message =
      error instanceof Error
        ? error.message
        : "Failed to send verification email.";
    return NextResponse.json(
      { success: false, message },
      { status: 500 }
    );
  }
}
