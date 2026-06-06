
export type ToolType = 'certificate' | 'merger' | 'sms' | 'exam';
export type IdentityKey = 'national_code' | 'phone' | 'name' | 'father_name' | 'province' | 'city' | 'group_name';
export type MergeStrategy = 'complete' | 'accurate' | 'shortest' | 'join' | 'longest_name' | 'most_words';

export interface ExamQuestion {
  id: string; // Column header or ID
  text: string;
  correctAnswer: string;
  subSectionId?: string;
  points?: number;
}

export interface ExamSubSection {
  id: string;
  name: string;
  instructor: string;
  totalPoints: number;
  defaultPoints?: number;
}

export interface ExamTemplate {
  id: string;
  name: string;
  questions: ExamQuestion[];
  subSections: ExamSubSection[];
  createdAt: number;
  duplicateStrategy?: 'keep_highest' | 'keep_latest' | 'keep_earliest';
  uidColumn?: string;
  passingScore?: number;
}


export interface TextElement {
  id: string;
  name?: string;
  template: string;
  x: number;
  y: number;
  fontSize: number;
  color: string;
  rotation: number;
  fontFamily: string;
  textAlign: 'right' | 'center' | 'left' | 'justify';
  maxWidth: number;
  lineHeight: number;
  isBold?: boolean;
  isVisible?: boolean;
  fillColor?: string;
  height?: number;
  borderRadius?: number;
  isRichText?: boolean;
}

export interface PresetLayout {
  id: string;
  name: string;
  elements: TextElement[];
}

export interface ExcelRow {
  [key: string]: any;
}

export interface SmsLogEntry {
  id: string;
  id_group_send: string;
  timestamp: string;
  recipientCount: number;
  smsCount: number;
  template: string;
  filename: string;
  details?: {
    number: string;
    text: string;
    status: string;
    name?: string;
  }[];
  summary?: {
    delivered: number;
    failed: number;
    pending: number;
  };
}

export interface MergedData {
  rows: ExcelRow[];
  headers: Set<string>;
}

export interface ReviewCluster {
  id: string;
  province: string;
  members: any[];
  decision: 'merge' | 'separate' | 'pending';
  conflictReason: string;
}
