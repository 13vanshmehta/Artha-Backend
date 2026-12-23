import { EMAIL_DESIGN_TOKENS } from './email.tokens';
import { escapeHtml } from './email.utils';

const tokens = EMAIL_DESIGN_TOKENS;

/**
 * Standard title and subtitle for inside the email card.
 */
export function renderEmailHeading(title: string, subtitle?: string): string {
  return `
    <h1 class="text-navy" style="margin: 0 0 ${subtitle ? '10px' : '22px'} 0; font-size: 30px; font-weight: 500; color: #111111; line-height: 1.2; letter-spacing: -0.6px; text-align: center;">
      ${escapeHtml(title)}
    </h1>
    ${
      subtitle
        ? `<p class="text-secondary" style="margin: 0 0 24px 0; font-size: 14.5px; color: #4B5563; line-height: 1.55; text-align: center;">${escapeHtml(subtitle)}</p>`
        : ''
    }
  `;
}

/**
 * Clean sharp rectangular black button (Arc-inspired minimal CTA).
 */
export function renderCtaButton(label: string, url: string): string {
  return `
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" align="center" style="margin: 28px auto;">
      <tr>
        <td align="center" class="bg-navy" style="border-radius: 2px; background-color: #000000;">
          <a href="${escapeHtml(url)}" target="_blank" class="text-inverse" style="display: inline-block; padding: 14px 32px; font-size: 14px; font-weight: 500; color: #FFFFFF; text-decoration: none; border-radius: 2px; line-height: 1.2; letter-spacing: 0.1px;">
            ${escapeHtml(label)} &nbsp;&rsaquo;
          </a>
        </td>
      </tr>
    </table>
  `;
}

/**
 * Minimal crisp verification code box.
 */
export function renderOtpBox(code: string, expiryNote?: string): string {
  return `
    <div style="margin: 28px 0; text-align: center;">
      <div class="bg-otp" style="display: inline-block; background-color: #FFFFFF; border: 1px solid #111111; border-radius: 4px; padding: 16px 32px; max-width: 100%; box-sizing: border-box;">
        <span class="text-navy" style="font-family: ${tokens.typography.codeFontFamily}; font-size: 30px; font-weight: 600; letter-spacing: 8px; color: #111111; display: inline-block;">
          ${escapeHtml(code)}
        </span>
      </div>
      ${
        expiryNote
          ? `<p class="text-secondary" style="margin: 10px 0 0 0; font-size: 13px; color: #6B7280; text-align: center;">${escapeHtml(expiryNote)}</p>`
          : ''
      }
    </div>
  `;
}

/**
 * Clean information, security, or warning panel.
 */
export function renderInfoPanel(
  content: string,
  variant: 'info' | 'security' | 'warning' | 'success' = 'info',
): string {
  let bgColor: string = tokens.colors.infoSurface;
  let borderColor: string = tokens.colors.infoBorder;
  let textColor: string = tokens.colors.textPrimary;
  let bgClass = 'bg-panel-info';
  let textClass = 'text-primary';
  let label = 'Note:';

  if (variant === 'security') {
    bgColor = tokens.colors.infoSurface;
    borderColor = tokens.colors.infoBorder;
    textColor = tokens.colors.primaryNavy;
    bgClass = 'bg-panel-info';
    textClass = 'text-navy';
    label = 'Security Notice:';
  } else if (variant === 'warning') {
    bgColor = tokens.colors.warningSurface;
    borderColor = tokens.colors.warningBorder;
    textColor = tokens.colors.warning;
    bgClass = 'bg-panel-warning';
    textClass = 'text-warning';
    label = 'Important:';
  } else if (variant === 'success') {
    bgColor = tokens.colors.successSurface;
    borderColor = tokens.colors.successBorder;
    textColor = tokens.colors.success;
    bgClass = 'bg-panel-success';
    textClass = 'text-success';
    label = 'Confirmed:';
  }

  return `
    <div class="${bgClass} ${textClass}" style="background-color: ${bgColor}; border: 1px solid ${borderColor}; border-radius: 6px; padding: 14px 16px; margin: 24px 0; font-size: 13px; line-height: 1.5; color: ${textColor}; word-wrap: break-word;">
      <strong>${label}</strong> ${escapeHtml(content)}
    </div>
  `;
}

/**
 * Clean key-value details table for expense records, device details, or dates.
 */
export function renderDetailsTable(
  rows: { label: string; value: string; isBold?: boolean }[],
): string {
  // Padding is applied per-<td>, not on the <table> itself: many clients
  // (Gmail's renderer included) ignore CSS `padding` set directly on a
  // <table>, which previously let this block bleed edge-to-edge inside the
  // card instead of respecting its border/inset.
  const renderedRows = rows
    .map(
      (r, idx) => `
      <tr>
        <td class="hairline" style="padding: 10px 16px; ${idx < rows.length - 1 ? `border-bottom: 1px solid ${tokens.colors.divider};` : ''} font-size: 13px; color: ${tokens.colors.textSecondary}; vertical-align: top; width: 38%; word-wrap: break-word;">
          <span class="text-secondary" style="color: ${tokens.colors.textSecondary};">${escapeHtml(r.label)}</span>
        </td>
        <td class="hairline" style="padding: 10px 16px; ${idx < rows.length - 1 ? `border-bottom: 1px solid ${tokens.colors.divider};` : ''} font-size: 13px; font-weight: ${r.isBold ? '600' : '400'}; text-align: right; vertical-align: top; width: 62%; word-wrap: break-word;">
          <span class="text-primary" style="color: ${tokens.colors.textPrimary};">${escapeHtml(r.value)}</span>
        </td>
      </tr>
    `,
    )
    .join('');

  return `
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="details-table bg-surface" style="background-color: #FFFFFF; border-top: 1px solid #E5E7EB; border-bottom: 1px solid #E5E7EB; margin: 24px 0; text-align: left;">
      ${renderedRows}
    </table>
  `;
}

/**
 * Subtle divider.
 */
export function renderDivider(): string {
  return `<hr style="border: 0; border-top: 1px solid ${tokens.colors.divider}; margin: 24px 0;" />`;
}
