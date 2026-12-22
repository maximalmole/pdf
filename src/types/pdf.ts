export type ToolMode =
  | 'select'
  | 'text'
  | 'draw'
  | 'highlight'
  | 'signature'
  | 'stamp'
  | 'redaction'
  | 'image'
  | 'edit_native_text';

export type AppView = 'editor' | 'merge';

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
  pdfWidth: number; // in PDF points
  pdfHeight: number; // in PDF points
  fontSize: number; // in PDF points
  fontName?: string;
  fontFamily?: FontFamilyType;
  isBold?: boolean;
  isItalic?: boolean;
  isUnderline?: boolean;
  color?: string;
  bgColor?: string; // 'transparent' | '#ffffff' | custom hex
  maskBackground?: boolean; // false by default so PDF structures/lines are not wiped out
  isModified: boolean;
  isDeleted?: boolean;
}

export interface PageAnnotations {
  texts: TextAnnotation[];
  drawings: DrawingPath[];
  signatures: SignatureAnnotation[];
  stamps: StampAnnotation[];
  redactions: RedactionAnnotation[];
  images: ImageAnnotation[];
  nativeTexts?: EditablePdfText[]; // In-situ editable PDF text lines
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
