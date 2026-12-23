import { EMAIL_DESIGN_TOKENS } from './email.tokens';
import { EmailSystemConfig } from './email.types';
import { escapeHtml } from './email.utils';

export interface EmailLayoutOptions {
  title: string;
  preheader: string;
  contentHtml: string;
  config: EmailSystemConfig;
}

export function renderEmailLayout(options: EmailLayoutOptions): string {
  const { title, preheader, contentHtml, config } = options;
  const tokens = EMAIL_DESIGN_TOKENS;

  const appName = escapeHtml(config.appName || tokens.branding.appName);
  const tagline = escapeHtml(tokens.branding.tagline);
  const supportEmail = escapeHtml(
    config.supportEmail || tokens.branding.defaultSupportEmail,
  );
  const logoUrl = config.logoUrl || tokens.branding.defaultLogoUrl;
  const currentYear = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${escapeHtml(title)}</title>
  <!--[if mso]>
  <style type="text/css">
    body, table, td {font-family: Arial, Helvetica, sans-serif !important;}
  </style>
  <![endif]-->
  <style type="text/css">
    body {
      margin: 0;
      padding: 0;
      -webkit-text-size-adjust: 100%;
      -ms-text-size-adjust: 100%;
      background-color: ${tokens.colors.emailBackground};
    }
    table {
      border-collapse: collapse;
      mso-table-lspace: 0pt;
      mso-table-rspace: 0pt;
    }
    img {
      border: 0;
      height: auto;
      line-height: 100%;
      outline: none;
      text-decoration: none;
    }
    @media only screen and (max-width: 600px) {
      .email-container {
        width: 100% !important;
        max-width: 100% !important;
      }
      .card-body {
        padding: 28px 20px !important;
      }
      .details-table td {
        padding-left: 14px !important;
        padding-right: 14px !important;
      }
    }
    /* Lock the design to the light palette — prevents Gmail/Outlook/Apple Mail
       "smart" dark mode from re-coloring individual elements and breaking the
       layout (borders/dividers surviving while backgrounds invert). */
    :root {
      color-scheme: light;
      supported-color-schemes: light;
    }
    [data-ogsc] .bg-page,
    [data-ogsb] .bg-page {
      background-color: ${tokens.colors.emailBackground} !important;
    }
    [data-ogsc] .bg-card,
    [data-ogsb] .bg-card {
      background-color: ${tokens.colors.cardBackground} !important;
      border-color: ${tokens.colors.border} !important;
    }
    [data-ogsc] .bg-surface,
    [data-ogsb] .bg-surface {
      background-color: #FBFDFF !important;
      border-color: ${tokens.colors.border} !important;
    }
    [data-ogsc] .hairline,
    [data-ogsb] .hairline {
      border-color: ${tokens.colors.divider} !important;
    }
    [data-ogsc] .bg-navy,
    [data-ogsb] .bg-navy {
      background-color: ${tokens.colors.primaryNavy} !important;
    }
    [data-ogsc] .bg-otp,
    [data-ogsb] .bg-otp {
      background-color: ${tokens.colors.lightBlueSurface} !important;
      border-color: ${tokens.colors.infoBorder} !important;
    }
    [data-ogsc] .bg-panel-info,
    [data-ogsb] .bg-panel-info {
      background-color: ${tokens.colors.infoSurface} !important;
      border-color: ${tokens.colors.infoBorder} !important;
    }
    [data-ogsc] .bg-panel-warning,
    [data-ogsb] .bg-panel-warning {
      background-color: ${tokens.colors.warningSurface} !important;
      border-color: ${tokens.colors.warningBorder} !important;
    }
    [data-ogsc] .bg-panel-success,
    [data-ogsb] .bg-panel-success {
      background-color: ${tokens.colors.successSurface} !important;
      border-color: ${tokens.colors.successBorder} !important;
    }
    [data-ogsc] .text-navy { color: ${tokens.colors.primaryNavy} !important; }
    [data-ogsc] .text-primary { color: ${tokens.colors.textPrimary} !important; }
    [data-ogsc] .text-secondary { color: ${tokens.colors.textSecondary} !important; }
    [data-ogsc] .text-muted { color: ${tokens.colors.textMuted} !important; }
    [data-ogsc] .text-inverse { color: ${tokens.colors.textInverse} !important; }
    [data-ogsc] .text-warning { color: ${tokens.colors.warning} !important; }
    [data-ogsc] .text-success { color: ${tokens.colors.success} !important; }
  </style>
</head>
<body style="margin:0;padding:0;background-color:${tokens.colors.emailBackground};font-family:${tokens.typography.fontFamily};">
  <!-- Preheader text for inbox snippet -->
  <div style="display:none;font-size:1px;color:${tokens.colors.emailBackground};line-height:1px;max-height:0px;max-width:0px;opacity:0;overflow:hidden;mso-hide:all;">
    ${escapeHtml(preheader)}
  </div>

  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="bg-page" style="background-color:#FFFFFF;">
    <tr>
      <td align="center" style="padding: 48px 20px 36px 20px;">
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="email-container" style="max-width:${tokens.dimensions.containerMaxWidth};margin:0 auto;background-color:#FFFFFF;">
          <!-- Centered Minimal Logo -->
          <tr>
            <td align="center" style="padding-bottom: 28px;">
              ${
                logoUrl
                  ? `<img src="${escapeHtml(logoUrl)}" alt="${appName}" width="44" height="44" style="display:block;border-radius:10px;margin:0 auto;" />`
                  : `<span style="font-size:20px;font-weight:700;color:#111111;letter-spacing:-0.4px;">${appName}</span>`
              }
            </td>
          </tr>

          <!-- Centered Clean Content -->
          <tr>
            <td align="center" class="card-body text-primary" style="padding: 0 8px 36px 8px;color:${tokens.colors.textPrimary};font-size:15px;line-height:1.65;text-align:center;">
              ${contentHtml}
            </td>
          </tr>

          <!-- Subtle Divider + Quiet Sign-Off -->
          <tr>
            <td align="center" style="padding: 28px 8px 18px 8px;border-top:1px solid #F3F4F6;">
              <p style="margin:0 0 4px 0;font-size:20px;font-weight:500;color:#111111;letter-spacing:-0.3px;">
                Thank you for using ${appName}
              </p>
              <p style="margin:0;font-size:13.5px;color:#4B5563;">
                ${tagline}
              </p>
            </td>
          </tr>

          <!-- Minimal Footer Links -->
          <tr>
            <td align="center" style="padding-top: 20px;font-size:11.5px;line-height:1.8;color:#6B7280;">
              <p style="margin:0;">
                <a href="mailto:${supportEmail}" style="color:#6B7280;text-decoration:underline;">${supportEmail}</a>
              </p>
              <p style="margin:2px 0 0 0;color:#9CA3AF;font-size:11px;">
                &copy; ${currentYear} ${appName}. This is an automated security message.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
