export class ApiError extends Error {
  statusCode: number;
  code: string;
  userMessage: string;
  fieldErrors?: Record<string, string>;
  action?: string;
  retryable?: boolean;

  constructor(
    statusCode: number,
    code: string,
    userMessage: string,
    options: {
      fieldErrors?: Record<string, string>;
      action?: string;
      retryable?: boolean;
    } = {}
  ) {
    super(userMessage);
    this.statusCode = statusCode;
    this.code = code;
    this.userMessage = userMessage;
    this.fieldErrors = options.fieldErrors;
    this.action = options.action;
    this.retryable = options.retryable;
  }
}

export function assertFound<T>(value: T, message = "数据不存在"): NonNullable<T> {
  if (!value) {
    throw new ApiError(404, "NOT_FOUND", message);
  }
  return value as NonNullable<T>;
}
