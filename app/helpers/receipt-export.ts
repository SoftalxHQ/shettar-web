import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { resolveApiUrl } from '@/app/helpers/api-base-url';

export type ReceiptFileNameInput = {
  type?: string;
  receiptKind?: string;
  requestId?: string;
  bookingId?: string;
  orderNumber?: string;
  purchasedAt?: string;
};

function sanitizeFileStem(value?: string): string {
  const slug = (value || 'receipt')
    .replace(/[^\w.-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || 'Shettar-Receipt';
}

function receiptKindLabel(input: ReceiptFileNameInput): string {
  const kind = input.receiptKind;
  const type = (input.type || '').toLowerCase();
  if (kind === 'booking') return 'Hotel-Stay';
  if (kind === 'order') return 'Room-Service';
  if (kind === 'topup') return 'Wallet-Top-up';
  if (kind === 'refund') return 'Refund';
  if (type.includes('airtime')) return 'Airtime';
  if (type.includes('data')) return 'Data';
  if (type.includes('electric')) return 'Electricity';
  if (type.includes('tv')) return 'TV';
  if (type.includes('top')) return 'Wallet-Top-up';
  if (type.includes('room')) return 'Room-Service';
  if (type.includes('hotel') || type.includes('booking')) return 'Hotel-Stay';
  return 'Receipt';
}

export function descriptiveReceiptFileName(input: ReceiptFileNameInput, reference?: string): string {
  const ref = sanitizeFileStem(
    reference || input.requestId || input.bookingId || input.orderNumber || 'receipt',
  );
  let date = '';
  if (input.purchasedAt) {
    const parsed = new Date(input.purchasedAt);
    if (!Number.isNaN(parsed.getTime())) date = parsed.toISOString().slice(0, 10);
  }
  return ['Shettar', receiptKindLabel(input), ref, date].filter(Boolean).join('-');
}

function receiptFileName(fileStem?: string): string {
  return sanitizeFileStem(fileStem);
}

function pdfFileName(fileStem?: string): string {
  return `${sanitizeFileStem(fileStem)}.pdf`;
}

const STYLE_PROPS = [
  'color',
  'backgroundColor',
  'backgroundImage',
  'borderTopColor',
  'borderRightColor',
  'borderBottomColor',
  'borderLeftColor',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'borderTopStyle',
  'borderRightStyle',
  'borderBottomStyle',
  'borderLeftStyle',
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomRightRadius',
  'borderBottomLeftRadius',
  'boxShadow',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'letterSpacing',
  'lineHeight',
  'textAlign',
  'textTransform',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'marginTop',
  'marginRight',
  'marginBottom',
  'marginLeft',
  'display',
  'flexDirection',
  'flexWrap',
  'justifyContent',
  'alignItems',
  'alignContent',
  'gap',
  'rowGap',
  'columnGap',
  'width',
  'height',
  'minWidth',
  'minHeight',
  'maxWidth',
  'maxHeight',
  'overflow',
  'opacity',
  'visibility',
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'zIndex',
  'wordBreak',
  'whiteSpace',
] as const;

/** html2canvas chokes on color-mix/oklch and Bootstrap modal transforms — bake safe inline styles onto a detached clone. */
function bakeExportClone(source: HTMLElement): HTMLElement {
  const clone = source.cloneNode(true) as HTMLElement;
  const sourceNodes = [source, ...Array.from(source.querySelectorAll<HTMLElement>('*'))];
  const cloneNodes = [clone, ...Array.from(clone.querySelectorAll<HTMLElement>('*'))];

  sourceNodes.forEach((srcNode, index) => {
    const dest = cloneNodes[index];
    if (!(srcNode instanceof HTMLElement) || !(dest instanceof HTMLElement)) return;

    const computed = window.getComputedStyle(srcNode);
    for (const prop of STYLE_PROPS) {
      const value = computed[prop as keyof CSSStyleDeclaration];
      if (typeof value === 'string' && value) {
        dest.style.setProperty(
          prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`),
          value
        );
      }
    }

    // Force opaque white card background for clean export
    if (dest.classList.contains('receipt-card')) {
      dest.style.backgroundColor = '#ffffff';
      dest.style.boxShadow = 'none';
    }
    if (dest.classList.contains('ticket-header') || dest.classList.contains('booking-pass-header')) {
      dest.style.backgroundColor = computed.backgroundColor || '#5143d9';
      dest.style.color = '#ffffff';
    }
  });

  // Strip print/action UI and style tags from the clone
  clone.querySelectorAll('.no-print, style').forEach((el) => el.remove());

  return clone;
}

function mountOffscreen(node: HTMLElement): () => void {
  const host = document.createElement('div');
  host.setAttribute('data-receipt-export-host', 'true');
  Object.assign(host.style, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: `${node.scrollWidth || node.offsetWidth || 480}px`,
    zIndex: '-1',
    pointerEvents: 'none',
    opacity: '1',
    background: '#ffffff',
  });
  host.appendChild(node);
  document.body.appendChild(host);
  return () => host.remove();
}

function srcForExportFetch(src: string): string {
  try {
    const parsed = new URL(src, typeof window !== 'undefined' ? window.location.href : undefined);
    if (parsed.pathname.includes('/rails/active_storage')) {
      return resolveApiUrl(`${parsed.pathname}${parsed.search}`);
    }
  } catch {
    /* keep original */
  }
  return src;
}

async function inlineImagesForExport(root: HTMLElement): Promise<string[]> {
  const objectUrls: string[] = [];
  const images = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    images.map(async (img) => {
      const src = img.getAttribute('src');
      if (!src || src.startsWith('data:') || src.startsWith('blob:')) return;
      const candidates = Array.from(new Set([src, srcForExportFetch(src)]));
      for (const candidate of candidates) {
        try {
          const proxy = `/api/export-image?src=${encodeURIComponent(candidate)}`;
          const response = await fetch(proxy);
          if (!response.ok) continue;
          const blob = await response.blob();
          if (!blob.type.startsWith('image/') && blob.type !== 'application/octet-stream') continue;
          const objectUrl = URL.createObjectURL(blob);
          objectUrls.push(objectUrl);
          img.removeAttribute('crossorigin');
          img.src = objectUrl;
          await img.decode().catch(
            () =>
              new Promise<void>((resolve) => {
                img.onload = () => resolve();
                img.onerror = () => resolve();
              })
          );
          return;
        } catch {
          /* try next candidate */
        }
      }
    })
  );
  return objectUrls;
}

export async function captureReceiptElement(element: HTMLElement): Promise<HTMLCanvasElement> {
  const clone = bakeExportClone(element);
  const cleanup = mountOffscreen(clone);
  let objectUrls: string[] = [];

  try {
    objectUrls = await inlineImagesForExport(clone);
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));

    return await html2canvas(clone, {
      scale: 2,
      useCORS: true,
      allowTaint: true,
      backgroundColor: '#ffffff',
      logging: false,
      foreignObjectRendering: false,
      width: clone.scrollWidth,
      height: clone.scrollHeight,
      windowWidth: clone.scrollWidth,
      windowHeight: clone.scrollHeight,
    });
  } finally {
    cleanup();
    objectUrls.forEach((url) => URL.revokeObjectURL(url));
  }
}

export async function downloadReceiptPng(element: HTMLElement, reference?: string): Promise<void> {
  const canvas = await captureReceiptElement(element);
  const link = document.createElement('a');
  link.download = `${receiptFileName(reference)}.png`;
  link.href = canvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export async function downloadReceiptPdf(element: HTMLElement, reference?: string): Promise<void> {
  const canvas = await captureReceiptElement(element);
  const imgData = canvas.toDataURL('image/png');

  const pdf = new jsPDF({
    orientation: canvas.width >= canvas.height ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 10;
  const maxWidth = pageWidth - margin * 2;
  const maxHeight = pageHeight - margin * 2;

  const ratio = Math.min(maxWidth / canvas.width, maxHeight / canvas.height);
  const renderWidth = canvas.width * ratio;
  const renderHeight = canvas.height * ratio;
  const x = (pageWidth - renderWidth) / 2;
  const y = margin;

  pdf.addImage(imgData, 'PNG', x, y, renderWidth, renderHeight);
  pdf.save(pdfFileName(reference));
}

export async function shareReceiptPng(
  element: HTMLElement,
  fileStem?: string,
  options?: { title?: string; text?: string }
): Promise<'shared' | 'downloaded'> {
  const canvas = await captureReceiptElement(element);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not create receipt image');

  const fileName = `${receiptFileName(fileStem)}.png`;
  const file = new File([blob], fileName, { type: 'image/png' });

  if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare?.({ files: [file] })) {
    await navigator.share({
      files: [file],
      title: options?.title || 'Shettar Receipt',
      text: options?.text || 'Shettar transaction receipt',
    });
    return 'shared';
  }

  const link = document.createElement('a');
  link.download = fileName;
  link.href = URL.createObjectURL(blob);
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);
  return 'downloaded';
}

export async function shareBookingPassPng(
  element: HTMLElement,
  bookingId?: string
): Promise<'shared' | 'downloaded'> {
  return shareReceiptPng(element, `Shettar-Hotel-Booking-${bookingId || 'reservation'}`, {
    title: 'Shettar Booking',
    text: 'Shettar booking confirmation',
  });
}
