export interface ApiResponse<T = unknown> {
  success: boolean;
  message?: string;
  data?: T;
  cached?: boolean;
  error?: string;
}
