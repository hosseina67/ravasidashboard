export const initAuth = (
  onAuthSuccess?: (user: any, token: string) => void,
  onAuthFailure?: () => void
) => {
  if (onAuthFailure) onAuthFailure();
  return () => {};
};

export const googleSignIn = async (): Promise<{ user: any; accessToken: string } | null> => {
  throw new Error("Google Sign-In has been disabled.");
};

export const getAccessToken = async (): Promise<string | null> => {
  return null;
};

export const logout = async () => {};

