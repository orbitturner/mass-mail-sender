/**
 * Mass Mail Sender for Deno
 *
 * This program reads recipient data from a JSON file and sends personalized
 * email templates to each recipient, replacing placeholders with their information.
 */

interface Recipient {
  email: string;
  name?: string;
  [key: string]: unknown; // Allow any additional fields for template replacement
}

interface EmailConfig {
  from: string;
  subject: string;
  smtp?: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    password: string;
  };
  resendApiKey?: string;
}

/**
 * Replace placeholders in template with recipient data
 * Supports {{field}} and {{field|default}} syntax
 */
function personalizeTemplate(template: string, recipient: Recipient): string {
  return template.replace(
    /\{\{(\w+)(?:\|([^}]+))?\}\}/g,
    (match, key, defaultValue) => {
      const value = recipient[key];
      if (value !== undefined && value !== null) {
        return String(value);
      }
      return defaultValue || match;
    },
  );
}

/**
 * Send email using Resend API
 */
async function sendEmailWithResend(
  apiKey: string,
  from: string,
  to: string,
  subject: string,
  html: string,
): Promise<boolean> {
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from: from,
        to: [to],
        subject: subject,
        html: html,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`❌ Failed to send email to ${to}:`, errorText);
      return false;
    }

    const data = await response.json();
    console.log(`✅ Email sent to ${to} (ID: ${data.id})`);
    return true;
  } catch (error) {
    console.error(`❌ Error sending email to ${to}:`, error);
    return false;
  }
}

/**
 * Send email using SMTP
 */
async function sendEmailWithSMTP(
  config: EmailConfig["smtp"],
  from: string,
  to: string,
  subject: string,
  html: string,
): Promise<boolean> {
  if (!config) {
    throw new Error("SMTP configuration is required");
  }

  try {
    // Use native Deno APIs for SMTP
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();

    // Helper function to read line from connection
    const readLine = async (
      conn: { read(p: Uint8Array): Promise<number | null> },
    ): Promise<string> => {
      const buffer = new Uint8Array(1);
      let line = "";
      while (true) {
        const n = await conn.read(buffer);
        if (n === null) break;
        const char = decoder.decode(buffer);
        line += char;
        if (line.endsWith("\r\n")) {
          return line.trim();
        }
      }
      return line.trim();
    };

    // Helper function to read multi-line SMTP response
    const readSmtpResponse = async (
      conn: { read(p: Uint8Array): Promise<number | null> },
    ): Promise<string> => {
      let fullResponse = "";
      while (true) {
        const line = await readLine(conn);
        fullResponse += line + "\n";
        // Multi-line responses end when line starts with status code + space (not hyphen)
        // Format: "250 " or "220 " (final line) vs "250-" (continuation)
        if (/^\d{3} /.test(line)) {
          break;
        }
      }
      return fullResponse.trim();
    };

    // Helper function to send command and wait for response
    const sendCommand = async (
      conn: {
        write(p: Uint8Array): Promise<number>;
        read(p: Uint8Array): Promise<number | null>;
      },
      command: string,
    ): Promise<string> => {
      await conn.write(encoder.encode(command + "\r\n"));
      return await readSmtpResponse(conn);
    };

    let conn: Deno.TcpConn | Deno.TlsConn;

    if (config.secure) {
      // Direct TLS connection (port 465)
      conn = await Deno.connectTls({
        hostname: config.host,
        port: config.port,
      });
      // Read initial greeting
      const greeting = await readLine(conn);
      // Send EHLO
      const ehloResponse = await sendCommand(conn, `EHLO ${config.host}`);
      const lastLine = ehloResponse.split("\n").pop() || "";
      if (!lastLine.startsWith("250")) {
        throw new Error(`EHLO failed: ${ehloResponse}`);
      }
    } else {
      // Plain connection (port 587 with STARTTLS)
      const tcpConn = await Deno.connect({
        hostname: config.host,
        port: config.port,
      });

      // Read initial greeting
      await readLine(tcpConn);

      // Send EHLO
      const ehloResponse = await sendCommand(tcpConn, `EHLO ${config.host}`);
      const ehloLastLine = ehloResponse.split("\n").pop() || "";
      if (!ehloLastLine.startsWith("250")) {
        throw new Error(`EHLO failed: ${ehloResponse}`);
      }

      // Send STARTTLS command
      const starttlsResponse = await sendCommand(tcpConn, "STARTTLS");
      const starttlsLastLine = starttlsResponse.split("\n").pop() || "";
      if (!starttlsLastLine.startsWith("220")) {
        throw new Error(`STARTTLS failed: ${starttlsResponse}`);
      }

      // Upgrade to TLS
      conn = await Deno.startTls(tcpConn, {
        hostname: config.host,
      });

      // Send EHLO again after TLS
      const ehloTlsResponse = await sendCommand(conn, `EHLO ${config.host}`);
      const ehloTlsLastLine = ehloTlsResponse.split("\n").pop() || "";
      if (!ehloTlsLastLine.startsWith("250")) {
        throw new Error(`EHLO after TLS failed: ${ehloTlsResponse}`);
      }
    }

    try {
      // Authentication
      const authResponse = await sendCommand(conn, "AUTH LOGIN");
      const authLastLine = authResponse.split("\n").pop() || "";
      if (!authLastLine.startsWith("334")) {
        throw new Error(`AUTH LOGIN failed: ${authResponse}`);
      }

      // Send username (base64 encoded)
      const usernameB64 = btoa(config.user).replace(/\n/g, "");
      const userResponse = await sendCommand(conn, usernameB64);
      const userLastLine = userResponse.split("\n").pop() || "";
      if (!userLastLine.startsWith("334")) {
        throw new Error(`Username authentication failed: ${userResponse}`);
      }

      // Send password (base64 encoded)
      const passwordB64 = btoa(config.password).replace(/\n/g, "");
      const passResponse = await sendCommand(conn, passwordB64);
      const passLastLine = passResponse.split("\n").pop() || "";
      if (!passLastLine.startsWith("235")) {
        throw new Error(`Password authentication failed: ${passResponse}`);
      }

      // Extract email from "Name <email>" format
      const fromEmail = from.match(/<(.+)>/)?.[1] || from;

      // Set sender
      const mailResponse = await sendCommand(
        conn,
        `MAIL FROM:<${fromEmail}>`,
      );
      const mailLastLine = mailResponse.split("\n").pop() || "";
      if (!mailLastLine.startsWith("250")) {
        throw new Error(`MAIL FROM failed: ${mailResponse}`);
      }

      // Set recipient
      const rcptResponse = await sendCommand(conn, `RCPT TO:<${to}>`);
      const rcptLastLine = rcptResponse.split("\n").pop() || "";
      if (!rcptLastLine.startsWith("250")) {
        throw new Error(`RCPT TO failed: ${rcptResponse}`);
      }

      // Send data
      const dataResponse = await sendCommand(conn, "DATA");
      const dataLastLine = dataResponse.split("\n").pop() || "";
      if (!dataLastLine.startsWith("354")) {
        throw new Error(`DATA failed: ${dataResponse}`);
      }

      // Construct email message
      const message = [
        `From: ${from}`,
        `To: ${to}`,
        `Subject: ${subject}`,
        `MIME-Version: 1.0`,
        `Content-Type: text/html; charset=UTF-8`,
        ``,
        html,
        `.`,
      ].join("\r\n");

      const sendResponse = await sendCommand(conn, message);
      const sendLastLine = sendResponse.split("\n").pop() || "";
      if (!sendLastLine.startsWith("250")) {
        throw new Error(`Email send failed: ${sendResponse}`);
      }

      // Quit
      await sendCommand(conn, "QUIT");

      console.log(`✅ Email sent to ${to} via SMTP`);
      return true;
    } finally {
      conn.close();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`❌ Error sending email via SMTP to ${to}: ${message}`);
    return false;
  }
}

/**
 * Main function to process and send emails
 */
async function main() {
  // Check for required arguments
  const recipientsFile = Deno.args[0] || "recipients.json";
  const templateFile = Deno.args[1] || "template.html";
  const configFile = Deno.args[2] || "config.json";

  console.log("📧 Mass Mail Sender");
  console.log("==================\n");

  // Read configuration
  let config: EmailConfig;
  try {
    const configText = await Deno.readTextFile(configFile);
    config = JSON.parse(configText);
    console.log(`✅ Configuration loaded from ${configFile}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`❌ Error reading config file: ${message}`);
    console.error(
      "\nPlease create a config.json file with the following structure:",
    );
    console.error(JSON.stringify(
      {
        from: "Your Name <[email protected]>",
        subject: "Your Email Subject",
        resendApiKey: "your_resend_api_key_here",
      },
      null,
      2,
    ));
    Deno.exit(1);
  }

  // Read recipients
  let recipients: Recipient[];
  try {
    const recipientsText = await Deno.readTextFile(recipientsFile);
    recipients = JSON.parse(recipientsText);
    console.log(
      `✅ Loaded ${recipients.length} recipients from ${recipientsFile}`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`❌ Error reading recipients file: ${message}`);
    Deno.exit(1);
  }

  // Read template
  let template: string;
  try {
    template = await Deno.readTextFile(templateFile);
    console.log(`✅ Email template loaded from ${templateFile}\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`❌ Error reading template file: ${message}`);
    Deno.exit(1);
  }

  // Validate recipients have email field
  const invalidRecipients = recipients.filter((r) => !r.email);
  if (invalidRecipients.length > 0) {
    console.error(
      `❌ Found ${invalidRecipients.length} recipients without email addresses`,
    );
    Deno.exit(1);
  }

  // Determine email sending method (Resend takes priority if both are configured)
  const useResend = config.resendApiKey !== undefined &&
    config.resendApiKey !== "";
  const useSMTP = config.smtp !== undefined;

  if (!useResend && !useSMTP) {
    console.error(
      "❌ No email sending method configured. Please provide either resendApiKey or smtp config.",
    );
    Deno.exit(1);
  }

  // Log which method will be used
  if (useResend && useSMTP) {
    console.log("⚠️  Both Resend and SMTP are configured. Using Resend API.");
  } else if (useResend) {
    console.log("📧 Using Resend API for sending emails");
  } else {
    console.log("📧 Using SMTP server for sending emails");
  }

  // Send emails
  console.log("🚀 Starting to send emails...\n");

  let successCount = 0;
  let failureCount = 0;

  for (let i = 0; i < recipients.length; i++) {
    const recipient = recipients[i];
    const personalizedHtml = personalizeTemplate(template, recipient);
    const personalizedSubject = personalizeTemplate(config.subject, recipient);

    console.log(
      `[${i + 1}/${recipients.length}] Processing ${recipient.email}...`,
    );

    let success = false;
    if (useResend) {
      success = await sendEmailWithResend(
        config.resendApiKey!,
        config.from,
        recipient.email,
        personalizedSubject,
        personalizedHtml,
      );
    } else if (useSMTP) {
      success = await sendEmailWithSMTP(
        config.smtp,
        config.from,
        recipient.email,
        personalizedSubject,
        personalizedHtml,
      );
    }

    if (success) {
      successCount++;
    } else {
      failureCount++;
    }

    // Add a small delay to avoid rate limiting (adjust as needed)
    if (i < recipients.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  // Summary
  console.log("\n" + "=".repeat(50));
  console.log("📊 Summary:");
  console.log(`   ✅ Successfully sent: ${successCount}`);
  console.log(`   ❌ Failed: ${failureCount}`);
  console.log(`   📧 Total: ${recipients.length}`);
}

// Run the program
if (import.meta.main) {
  main().catch((error) => {
    console.error("❌ Fatal error:", error);
    Deno.exit(1);
  });
}
