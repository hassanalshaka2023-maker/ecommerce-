import { randomUUID } from "node:crypto";
import { readFile, writeFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { spawnSync } from "node:child_process";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const envPath = join(projectRoot, ".env");
const args = process.argv.slice(2);

function compose(parameters, options = {}) {
  const result = spawnSync("docker", ["compose", ...parameters], {
    cwd: projectRoot,
    encoding: "utf8",
    windowsHide: true,
    timeout: 45_000,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      [result.stdout, result.stderr].filter(Boolean).join("\n").trim() ||
        "Docker Compose did not finish successfully.",
    );
  }
  return result.stdout.trim();
}

// This process only checks SMTP. It never consumes a queue or sends a message.
const verifyScript = `
import nodemailer from 'nodemailer';
const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM } = process.env;
if (SMTP_HOST !== 'smtp.gmail.com' || SMTP_PORT !== '465' ||
    !SMTP_USER || !SMTP_PASS || MAIL_FROM !== SMTP_USER) {
  console.error('Gmail is not configured. Run npm run email:setup first.');
  process.exit(2);
}
const transport = nodemailer.createTransport({
  host: SMTP_HOST, port: 465, secure: true,
  auth: { user: SMTP_USER, pass: SMTP_PASS },
  connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
});
try {
  await transport.verify();
  console.log('Gmail SMTP connection and authentication succeeded (TLS, port 465).');
} catch (error) {
  console.error('Gmail verification failed: ' + (error.code ?? 'SMTP_ERROR') +
    (error.responseCode ? ' (SMTP ' + error.responseCode + ')' : ''));
  process.exitCode = 1;
} finally {
  transport.close();
}
`;

function verify(envFile) {
  const prefix = envFile ? ["--env-file", envFile] : [];
  return compose(
    [
      ...prefix,
      "run",
      "--rm",
      "--no-deps",
      "-T",
      "worker",
      "node",
      "--input-type=module",
    ],
    { input: verifyScript },
  );
}

async function configure() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error(
      "Run npm run email:setup in your terminal to enter the App Password with hidden input.",
    );
  }
  let hidden = false;
  const output = new Writable({
    write(chunk, _encoding, callback) {
      if (!hidden) process.stdout.write(chunk);
      callback();
    },
  });
  const prompt = createInterface({
    input: process.stdin,
    output,
    terminal: true,
    historySize: 0,
  });
  let sender;
  let appPassword;
  try {
    const senderFlag = args.indexOf("--sender");
    sender = (
      (senderFlag >= 0 ? args[senderFlag + 1] : "") ||
      (await prompt.question("Sending Gmail address: "))
    ).trim();
    if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(sender)) {
      throw new Error(
        "Enter the full Gmail or Google Workspace email address.",
      );
    }
    console.log(
      "Create an App Password at https://myaccount.google.com/apppasswords",
    );
    process.stdout.write("Google App Password (hidden): ");
    hidden = true;
    appPassword = (await prompt.question("")).replace(/\s/g, "");
  } finally {
    prompt.close();
    if (hidden) process.stdout.write("\n");
  }
  if (!/^[a-zA-Z0-9]{16}$/.test(appPassword)) {
    throw new Error(
      "Use Google's 16-character App Password. Spaces are removed automatically.",
    );
  }

  const existing = await readFile(envPath, "utf8").catch((error) => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
  const retained = existing
    .split(/\r?\n/)
    .filter(
      (line) =>
        !/^\s*(?:export\s+)?(?:SMTP_HOST|SMTP_PORT|SMTP_USER|SMTP_PASS|MAIL_FROM)\s*=/.test(
          line,
        ),
    )
    .join("\n")
    .trimEnd();
  const configured = [
    retained,
    "SMTP_HOST=smtp.gmail.com",
    "SMTP_PORT=465",
    `SMTP_USER=${sender}`,
    `SMTP_PASS=${appPassword}`,
    `MAIL_FROM=${sender}`,
    "",
  ].join("\n");
  const candidate = join(projectRoot, `.env.gmail-pending-${randomUUID()}`);
  try {
    await writeFile(candidate, configured, { encoding: "utf8", mode: 0o600 });
    console.log(
      "Checking Google SMTP before updating .env or restarting the worker...",
    );
    console.log(verify(candidate));
    // Keep the current worker/configuration until Google accepts the credentials.
    await writeFile(envPath, configured, { encoding: "utf8", mode: 0o600 });
    console.log("Saved Gmail settings in .env. Restarting the email worker...");
    compose(["up", "-d", "--no-deps", "--force-recreate", "worker"]);
    console.log(
      "The email worker now uses Gmail. Create a new order to test customer delivery.",
    );
  } finally {
    await rm(candidate, { force: true });
  }
}

try {
  if (args.includes("--help")) {
    console.log("npm run email:setup -- --sender you@gmail.com");
    console.log(
      "Enter a Google App Password in the hidden prompt; Google 2-Step Verification must be enabled.",
    );
    console.log(
      "Settings are saved and the worker restarted only after Gmail authentication succeeds.",
    );
    console.log(
      "npm run email:verify checks the saved Gmail configuration without sending mail.",
    );
  } else if (args.includes("--verify")) {
    console.log(verify());
  } else {
    await configure();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
