import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { magicLink, emailOTP } from "better-auth/plugins";
import { Resend } from "resend";
import { db } from "./db";
import { logger } from "./logger";

/**
 * Shared email sender.
 * - RESEND_API_KEY configured: sends through Resend.
 * - Development without Resend: prints the email to the terminal, link or code
 *   included, so every sign-in method can be tried locally.
 * - Production without Resend: logs an error, never the content. Sign-in links
 *   and codes must not end up in production logs.
 */
async function sendEmail(to: string, subject: string, html: string) {
  if (process.env.RESEND_API_KEY) {
    const resend = new Resend(process.env.RESEND_API_KEY);
    await resend.emails.send({
      from: process.env.RESEND_FROM_EMAIL ?? "noreply@example.com",
      to,
      subject,
      html,
    });
    return;
  }

  if (process.env.NODE_ENV === "production") {
    logger.error("Email not sent: RESEND_API_KEY is not configured", {
      subject,
    });
    return;
  }

  // Dev fallback — printed to the terminal running pnpm dev.
  // Links are expanded first, otherwise removing the tags would drop their URL.
  const text = html
    .replace(/<a href="([^"]+)">(.*?)<\/a>/g, "$2 ($1)")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  console.log(
    `\n${"=".repeat(60)}\n${subject}\nTo: ${to}\n${text}\n${"=".repeat(60)}\n`
  );
}

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL || process.env.NEXT_PUBLIC_APP_URL,
  database: drizzleAdapter(db, { provider: "pg" }),

  // Email + password (always enabled)
  emailAndPassword: {
    enabled: true,
    sendResetPassword: async ({ user, url }) => {
      await sendEmail(
        user.email,
        "Reset your password",
        `<p>Click <a href="${url}">here</a> to reset your password. The link expires in 1 hour.</p>`
      );
    },
  },

  emailVerification: {
    sendOnSignUp: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendEmail(
        user.email,
        "Verify your email",
        `<p>Click <a href="${url}">here</a> to verify your account.</p>`
      );
    },
  },

  // Google OAuth (enabled when credentials are present)
  socialProviders: {
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? {
          google: {
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          },
        }
      : {}),
  },

  // Magic link + Email OTP (always registered; require Resend in production)
  plugins: [
    magicLink({
      sendMagicLink: async ({ email, url }) => {
        await sendEmail(
          email,
          "Your sign-in link",
          `<p>Click <a href="${url}">here</a> to sign in. The link expires in 1 hour.</p>`
        );
      },
    }),
    emailOTP({
      sendVerificationOTP: async ({ email, otp }: { email: string; otp: string }) => {
        await sendEmail(
          email,
          "Your verification code",
          `<p>Your code is: <strong>${otp}</strong>. It expires in 10 minutes.</p>`
        );
      },
    }),
  ],
});
