export type ToolMode =
  | 'select'
  | 'text'
  | 'draw'
  | 'highlight'
  | 'signature'
  | 'stamp'
  | 'redaction'
  | 'image'
  | 'edit_native_text'
  | 'form_fill';

export type AppView = 'editor' | 'merge' | 'tools';

export type ToolsTab =
  | 'split'
  | 'pdf_to_ppt'
  | 'pdf_to_jpg'
  | 'jpg_to_pdf'
  | 'translate'
  | 'watermark'
  | 'compress'
  | 'organize'
  | 'extract_text'
  | 'metadata'
  | 'manga_translate'
  | 'xml_to_pdf'
  | 'ebook_comic';

export type WatermarkPosition = 'diagonal' | 'center' | 'top' | 'bottom' | 'tile';

export interface WatermarkConfig {
  text: string;
  opacity: number; // 0.05 to 1.0
  fontSize: number; // pt
  color: string;
  angle: number; // degrees
  position: WatermarkPosition;
}

export interface PdfMetadataInfo {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  pageCount: number;
  sizeBytes: number;
  firstPageSize: string;
}

export interface Point {
  x: number; // in PDF points (1/72 inch) from top-left
  y: number; // in PDF points (1/72 inch) from top-left
}

export interface DrawingPath {
  id: string;
  points: Point[]; // in PDF points from top-left
  color: string;
  width: number; // in PDF points
  isHighlighter?: boolean;
}

export type FontFamilyType = 'Helvetica' | 'TimesRoman' | 'Courier';

export interface TextAnnotation {
  id: string;
  x: number; // in PDF points from top-left
  y: number; // in PDF points from top-left (top of text line)
  text: string;
  fontSize: number; // in PDF points (e.g. 10, 12, 14, 16, 20)
  fontColor: string;
  bgColor?: string; // 'transparent' | '#ffffff' | custom hex
  fontFamily?: FontFamilyType;
  isBold?: boolean;
  isItalic?: boolean;
  isUnderline?: boolean;
  width?: number;
}

export interface SignatureAnnotation {
  id: string;
  x: number; // in PDF points from top-left
  y: number; // in PDF points from top-left
  width: number; // in PDF points
  height: number; // in PDF points
  dataUrl: string;
  label?: string;
}

export interface StampAnnotation {
  id: string;
  x: number; // in PDF points from top-left
  y: number; // in PDF points from top-left
  width: number; // in PDF points
  height: number; // in PDF points
  text: string;
  color: string;
  date?: string;
}

export interface RedactionAnnotation {
  id: string;
  x: number; // in PDF points from top-left
  y: number; // in PDF points from top-left
  width: number; // in PDF points
  height: number; // in PDF points
  color: string;
}

export interface ImageAnnotation {
  id: string;
  x: number; // in PDF points from top-left
  y: number; // in PDF points from top-left
  width: number; // in PDF points
  height: number; // in PDF points
  dataUrl: string;
}

/**
 * Text extracted directly from the PDF stream that can be edited in-place
 */
export interface EditablePdfText {
  id: string;
  pageNumber: number;
  originalText: string;
  currentText: string;
  pdfX: number; // in PDF points (origin at bottom-left)
  pdfY: number; // in PDF points (baseline, origin at bottom-left)
  originalPdfY?: number; // original extracted baseline Y for reflow / restore
  pdfWidth: number; // in PDF points
  pdfHeight: number; // in PDF points
  maxWidthPt?: number; // computed max wrap width (respects page edge & next column)
  fontSize: number; // in PDF points
  originalFontSize?: number; // original extracted font size for reset
  fontName?: string;
  fontFamily?: FontFamilyType;
  isBold?: boolean;
  isItalic?: boolean;
  isUnderline?: boolean;
  color?: string;
  bgColor?: string; // 'transparent' | '#ffffff' | custom hex
  detectedBgColor?: string; // sampled background color right behind original PDF text
  maskBackground?: boolean; // false by default so new/grown text stays transparent
  isModified: boolean;
  isDeleted?: boolean;
}

export type FormFieldType = 'text' | 'checkbox' | 'select';

export interface FormFieldAnnotation {
  id: string;
  name?: string; // real AcroForm field name if available
  source: 'acroform' | 'visual' | 'manual';
  type: FormFieldType;
  x: number; // PDF points from top-left
  y: number; // PDF points from top-left
  width: number; // PDF points
  height: number; // PDF points
  value: string;
  checked?: boolean;
  options?: string[];
  fontSize?: number;
  textColor?: string;
  placeholder?: string;
  label?: string;
}

export type PageNumberPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export type PageNumberFormat = 'number' | 'x_of_y' | 'page_x' | 'page_x_of_y' | 'dash_x';

export interface PageNumberConfig {
  enabled: boolean;
  position: PageNumberPosition;
  format: PageNumberFormat;
  startNumber: number;
  skipFirstPage: boolean;
  fontSize: number;
  color: string;
  margin: number; // PDF points from edge
}

export interface PageAnnotations {
  texts: TextAnnotation[];
  drawings: DrawingPath[];
  signatures: SignatureAnnotation[];
  stamps: StampAnnotation[];
  redactions: RedactionAnnotation[];
  images: ImageAnnotation[];
  nativeTexts?: EditablePdfText[]; // In-situ editable PDF text lines
  textStripped?: boolean; // When true, original PDF text operators are stripped and nativeTexts are rendered reflowed
  formFields?: FormFieldAnnotation[]; // Detected or manually added fillable fields
}

export interface DocumentPage {
  pageNumber: number; // 1-indexed original page
  displayIndex: number; // current sequence
  rotation: number; // 0, 90, 180, 270
  width: number; // in PDF points
  height: number; // in PDF points
  thumbnailUrl?: string;
}

export interface TwoColumnBlock {
  leftTitle?: string;
  leftLines: string[];
  rightTitle?: string;
  rightLines: string[];
}

export interface StructuredDocElement {
  type:
    | 'heading1'
    | 'heading2'
    | 'heading3'
    | 'paragraph'
    | 'bullet_list'
    | 'table'
    | 'callout'
    | 'two_column';
  text?: string;
  items?: string[];
  headers?: string[];
  rows?: string[][];
  twoColumn?: TwoColumnBlock;
}

export interface StructuredDocument {
  title: string;
  subtitle?: string;
  documentType?: string;
  summary?: string;
  elements: StructuredDocElement[];
}

export interface LoadedPdfDocument {
  name: string;
  sizeBytes: number;
  pageCount: number;
  bytes: Uint8Array;
  pages: DocumentPage[];
}

export interface MangaBubble {
  id: string;
  box2d: [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalized 0-1000
  originalText: string;
  translatedText: string;
  bgColor: string;
  textColor: string;
  autoColor?: boolean;
  fontSizeScale: number;
  enabled: boolean;
  shape: 'ellipse' | 'rect';
}

export interface MangaPageItem {
  id: string;
  name: string;
  dataUrl: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  width: number;
  height: number;
  bubbles: MangaBubble[];
  translated: boolean;
  error?: string;
}

