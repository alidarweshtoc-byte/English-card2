import { auth } from '../firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFirestoreErrorForUi(error: unknown, fallback = 'حدث خطأ أثناء الاتصال بقاعدة بيانات Firestore.'): string {
  if (!error) return fallback;
  const rawMessage = error instanceof Error ? error.message : String(error);
  if (!rawMessage) return fallback;

  let extractedError = rawMessage;
  let operationType = '';
  let path = '';

  if (rawMessage.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMessage) as Partial<FirestoreErrorInfo>;
      if (typeof parsed.error === 'string' && parsed.error) {
        extractedError = parsed.error;
      }
      if (typeof parsed.operationType === 'string') {
        operationType = parsed.operationType;
      }
      if (typeof parsed.path === 'string') {
        path = parsed.path;
      }
    } catch {
      // keep rawMessage
    }
  }

  const lower = extractedError.toLowerCase();
  const contextSuffix = path ? ` [${operationType || 'firestore'}: ${path}]` : '';

  if (lower.includes('the client is offline') || lower.includes('unavailable') || lower.includes('network')) {
    return `تعذر الاتصال بخادم Firestore (تأكد من اتصال الإنترنت): ${extractedError}${contextSuffix}`;
  }
  if (lower.includes('permission') || lower.includes('insufficient')) {
    return `رفضت قواعد أمان Firestore العملية (صلاحيات غير كافية): ${extractedError}${contextSuffix}`;
  }
  if (lower.includes('quota exceeded')) {
    return `تم تجاوز الحصة اليومية المجانية لـ Firestore: ${extractedError}${contextSuffix}`;
  }

  return `${fallback} (${extractedError}${contextSuffix})`;
}
