# Mass Mail Sender - Deno Edition

A Deno.js program to send personalized email templates to a list of recipients from a JSON file.

## Features

- 📧 Send personalized emails to multiple recipients
- 🔄 Template placeholder replacement with recipient data
- 📝 Support for HTML email templates
- 🔧 Configurable email sending (Resend API or SMTP)
- ✅ Error handling and progress tracking

## Prerequisites

1. **Install Deno**: If you don't have Deno installed, download it from [deno.land](https://deno.land/)

   ```bash
   # On Windows (PowerShell)
   irm https://deno.land/install.ps1 | iex

   # On macOS/Linux
   curl -fsSL https://deno.land/install.sh | sh
   ```

2. **Set up an email service** (choose one):
   - **Option 1: Resend API** (Recommended - easiest to set up)
     - Sign up at [resend.com](https://resend.com)
     - Create an API key
     - Verify your email domain
   - **Option 2: SMTP Server** (Use your own SMTP server)
     - Works with any SMTP server (Gmail, Outlook, custom, etc.)
     - Requires SMTP credentials (host, port, username, password)

## Setup

1. **Clone or download this repository**

2. **Create a configuration file**:
   Copy `config.json.example` to `config.json` and fill in your details.

   **For Resend API:**
   ```json
   {
     "from": "Your Name <[email protected]>",
     "subject": "Your Email Subject, {{name}}!",
     "resendApiKey": "re_xxxxxxxxxxxxx"
   }
   ```
   **Important**: Make sure your email domain is verified with Resend before sending.

   **For SMTP Server:**
   ```json
   {
     "from": "Your Name <[email protected]>",
     "subject": "Your Email Subject, {{name}}!",
     "smtp": {
       "host": "smtp.gmail.com",
       "port": 587,
       "secure": false,
       "user": "your_email@gmail.com",
       "password": "your_app_password"
     }
   }
   ```
   
   **Common SMTP Settings:**
   - **Gmail**: host: `smtp.gmail.com`, port: `587` (TLS) or `465` (SSL), secure: `false` or `true`
   - **Outlook/Hotmail**: host: `smtp-mail.outlook.com`, port: `587`, secure: `false`
   - **Custom SMTP**: Use your provider's SMTP settings

   **Note**: You only need to configure ONE method (either `resendApiKey` OR `smtp`). If both are configured, Resend will be used.

3. **Prepare your recipients**:
   Edit `recipients.json` with your recipient list:
   ```json
   [
     {
       "email": "[email protected]",
       "name": "John Doe",
       "company": "Acme Corp",
       "position": "CEO"
     }
   ]
   ```

4. **Create your email template**:
   Edit `template.html` with your email template. Use `{{fieldName}}` or `{{fieldName|defaultValue}}` for placeholders:
   ```html
   <p>Hello {{name|Valued Customer}}!</p>
   <p>Your company: {{company}}</p>
   ```

## Usage

Run the program with Deno:

```bash
deno run --allow-read --allow-net send_emails.ts
```

You can also specify custom file paths:

```bash
deno run --allow-read --allow-net send_emails.ts recipients.json template.html config.json
```

### Command Line Arguments

1. **Recipients file** (default: `recipients.json`)
2. **Template file** (default: `template.html`)
3. **Config file** (default: `config.json`)

## Template Syntax

The template supports placeholder replacement using double curly braces:

- `{{name}}` - Replaces with recipient's name field
- `{{email}}` - Replaces with recipient's email
- `{{fieldName}}` - Replaces with any field from the recipient JSON
- `{{fieldName|defaultValue}}` - Uses default value if field is missing

**Example:**
```html
<p>Hello {{name|Friend}}!</p>
<p>Your email: {{email}}</p>
<p>Company: {{company|Unknown}}</p>
```

## Recipients JSON Format

Each recipient should have at minimum an `email` field. All other fields can be used in templates:

```json
[
  {
    "email": "[email protected]",
    "name": "John Doe",
    "company": "Acme Corp",
    "position": "CEO",
    "customField": "Custom Value"
  }
]
```

## Permissions

Deno requires explicit permissions:
- `--allow-read` - To read JSON and template files
- `--allow-net` - To send HTTP requests to email API

## Error Handling

The program will:
- Validate configuration before starting
- Check that all recipients have email addresses
- Report success/failure for each email
- Display a summary at the end

## Rate Limiting

The program includes a 500ms delay between emails to avoid rate limiting. Adjust this in `send_emails.ts` if needed.

## Troubleshooting

1. **"No email sending method configured"**
   - Make sure your `config.json` has either `resendApiKey` or `smtp` configuration

2. **"Failed to send email"**
   - **For Resend**: Check your API key is valid and your "from" email domain is verified
   - **For SMTP**: Verify your SMTP credentials are correct, check firewall settings, ensure port is open
   - Check recipient email addresses are valid
   - Some SMTP servers require app-specific passwords (like Gmail)

3. **"Error reading file"**
   - Ensure files exist in the current directory
   - Check file paths are correct

## Security Notes

- ⚠️ **Never commit `config.json`** with your API keys to version control
- Add `config.json` to `.gitignore`
- Use environment variables for production deployments

## License

MIT License - Feel free to use and modify as needed.

