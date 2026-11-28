import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import { auth } from '../firebase';
import { apiFetch } from '../lib/api';
import {
  ensureUserProfile,
  markNotificationsReadInFirestore,
  registerDriverProfileInFirestore,
  subscribeUserNotifications,
} from '../lib/firestoreService';
import type {
  DriverProfile,
  NotificationItem,
  PublicConfig,
  UserProfile,
} from '../types';

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  authReady: boolean;
  user: UserProfile | null;
  driver: DriverProfile | null;
  publicConfig: PublicConfig | null;
  notifications: NotificationItem[];
  unreadCount: number;
  loginWithEmail: (email: string, password: string) => Promise<{
    user: UserProfile;
    driver: DriverProfile | null;
  }>;
  registerPassengerWithEmail: (params: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
  }) => Promise<UserProfile>;
  registerDriverWithEmail: (params: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    motorcycleModel: string;
    motorcycleRegistration: string;
    licenseNumber: string;
    cnicNumber: string;
  }) => Promise<UserProfile>;
  sendPasswordReset: (email: string) => Promise<void>;
  sendVerificationEmailToCurrent: () => Promise<void>;
  reloadFirebaseUser: () => Promise<UserProfile | null>;
  changePassword: (newPassword: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [driver, setDriver] = useState<DriverProfile | null>(null);
  const [publicConfig, setPublicConfig] = useState<PublicConfig | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  useEffect(() => {
    apiFetch<PublicConfig>('/api/public-config')
      .then(setPublicConfig)
      .catch(() => {});
  }, []);

  const hydrateUser = useCallback(
    async (
      fbUser: FirebaseUser,
      preferredRole: 'passenger' | 'driver' = 'passenger',
      extraPhone = '',
      explicitFullName = ''
    ) => {
      const profile = await ensureUserProfile(
        fbUser,
        preferredRole,
        extraPhone,
        explicitFullName
      );
      setUser(profile.user);
      setDriver(profile.driver);
      return profile;
    },
    []
  );

  const authActionInFlightRef = React.useRef(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (!fbUser) {
        setUser(null);
        setDriver(null);
        setNotifications([]);
        setAuthReady(true);
        return;
      }
      if (authActionInFlightRef.current) {
        return;
      }
      try {
        await hydrateUser(fbUser);
      } catch (err) {
        console.error('Failed to load Firestore user profile:', err);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, [hydrateUser]);

  // Attach Firestore notifications listener ONLY when auth is ready & user authenticated
  useEffect(() => {
    if (!authReady || !firebaseUser) {
      setNotifications([]);
      return;
    }
    return subscribeUserNotifications(firebaseUser.uid, setNotifications);
  }, [authReady, firebaseUser]);

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      authActionInFlightRef.current = true;
      try {
        const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
        setFirebaseUser(cred.user);
        return await hydrateUser(cred.user, 'passenger');
      } finally {
        authActionInFlightRef.current = false;
        setAuthReady(true);
      }
    },
    [hydrateUser]
  );

  const registerPassengerWithEmail = useCallback(
    async (params: {
      fullName: string;
      email: string;
      phone: string;
      password: string;
    }) => {
      authActionInFlightRef.current = true;
      try {
        const cred = await createUserWithEmailAndPassword(
          auth,
          params.email.trim(),
          params.password
        );
        await updateProfile(cred.user, { displayName: params.fullName.trim() });
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // Non-blocking verification dispatch
        }
        setFirebaseUser(cred.user);
        const res = await hydrateUser(
          cred.user,
          'passenger',
          params.phone.trim(),
          params.fullName.trim()
        );
        return res.user;
      } finally {
        authActionInFlightRef.current = false;
        setAuthReady(true);
      }
    },
    [hydrateUser]
  );

  const registerDriverWithEmail = useCallback(
    async (params: {
      fullName: string;
      email: string;
      phone: string;
      password: string;
      motorcycleModel: string;
      motorcycleRegistration: string;
      licenseNumber: string;
      cnicNumber: string;
    }) => {
      authActionInFlightRef.current = true;
      try {
        const cred = await createUserWithEmailAndPassword(
          auth,
          params.email.trim(),
          params.password
        );
        await updateProfile(cred.user, { displayName: params.fullName.trim() });
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // Non-blocking verification dispatch
        }
        setFirebaseUser(cred.user);
        await registerDriverProfileInFirestore(cred.user, {
          fullName: params.fullName.trim(),
          phone: params.phone.trim(),
          motorcycleModel: params.motorcycleModel.trim(),
          motorcycleRegistration: params.motorcycleRegistration.trim(),
          licenseNumber: params.licenseNumber.trim(),
          cnicNumber: params.cnicNumber.trim(),
        });
        const res = await hydrateUser(
          cred.user,
          'driver',
          params.phone.trim(),
          params.fullName.trim()
        );
        return res.user;
      } finally {
        authActionInFlightRef.current = false;
        setAuthReady(true);
      }
    },
    [hydrateUser]
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const sendVerificationEmailToCurrent = useCallback(async () => {
    if (!auth.currentUser) throw new Error('Please sign in first.');
    await sendEmailVerification(auth.currentUser);
  }, []);

  const reloadFirebaseUser = useCallback(async () => {
    if (!auth.currentUser) return null;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    setFirebaseUser(auth.currentUser);
    const profile = await hydrateUser(auth.currentUser);
    return profile.user;
  }, [hydrateUser]);

  const changePassword = useCallback(async (newPassword: string) => {
    if (!auth.currentUser) throw new Error('Please sign in first.');
    await updatePassword(auth.currentUser, newPassword);
  }, []);

  const refreshMe = useCallback(async () => {
    if (!auth.currentUser) return;
    await hydrateUser(auth.currentUser);
  }, [hydrateUser]);

  const logout = useCallback(async () => {
    await signOut(auth);
    setUser(null);
    setDriver(null);
    setNotifications([]);
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    await markNotificationsReadInFirestore(notifications);
  }, [notifications]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        authReady,
        user,
        driver,
        publicConfig,
        notifications,
        unreadCount,
        loginWithEmail,
        registerPassengerWithEmail,
        registerDriverWithEmail,
        sendPasswordReset,
        sendVerificationEmailToCurrent,
        reloadFirebaseUser,
        changePassword,
        logout,
        refreshMe,
        markAllNotificationsRead,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
