import React, { useEffect, useState } from 'react';
import { Bike, CheckCircle2, Lock, Mail, Shield, User } from 'lucide-react';
import { Button, Card, Input, Label } from '../components/ui/Primitives';
import { useAuth } from '../context/AuthContext';
import { ADMIN_EMAIL } from '../lib/firestoreService';

interface AuthPageProps {
  onNavigate: (path: string) => void;
  defaultMode?: 'standard' | 'admin';
}

function mapFirebaseAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method → Email/Password). Enable it in Firebase Console first.';
  }
  if (
    raw.includes('auth/invalid-credential') ||
    raw.includes('auth/wrong-password') ||
    raw.includes('auth/user-not-found')
  ) {
    return 'Invalid email or password. Please check your credentials or create an account.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists. Please sign in instead.';
  }
  if (raw.includes('auth/weak-password')) {
    return 'Password must be at least 6 characters long.';
  }
  if (raw.includes('auth/invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (raw.includes('auth/too-many-requests')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  return raw;
}

export function LoginPage({ onNavigate, defaultMode = 'standard' }: AuthPageProps) {
  const {
    loginWithEmail,
    registerPassengerWithEmail,
    sendPasswordReset,
    sendVerificationEmailToCurrent,
    reloadFirebaseUser,
    user,
    firebaseUser,
    driver,
    logout,
  } = useAuth();

  const [mode, setMode] = useState<'standard' | 'admin'>(defaultMode);
  const [adminTabAction, setAdminTabAction] = useState<'login' | 'create'>('login');
  const [adminFullName, setAdminFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetSent, setResetSent] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setMode(defaultMode);
    setError(null);
    setResetSent(false);
    if (defaultMode === 'admin' && !email) {
      setEmail(ADMIN_EMAIL);
    }
  }, [defaultMode]);

  const redirectForRole = (role: string, hasDriverProfile: boolean) => {
    if (role === 'admin') onNavigate('/admin');
    else if (role === 'driver') onNavigate(hasDriverProfile ? '/driver' : '/driver-register');
    else onNavigate('/book');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetSent(false);
    setLoading(true);
    try {
      const profile = await loginWithEmail(email, password);
      if (profile.user.is_suspended) {
        setError('This account is suspended. Please contact Ride AI Lahore support.');
        return;
      }
      if (mode === 'admin' && profile.user.role !== 'admin') {
        if (profile.user.email.toLowerCase() === ADMIN_EMAIL) {
          setError(
            'Your admin email is signed in, but Firebase requires email verification once before granting Admin Panel permissions. Use the verification box below.'
          );
          return;
        }
        setError(`Account ${profile.user.email} does not have admin permissions.`);
        return;
      }
      redirectForRole(profile.user.role, Boolean(profile.driver));
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleCreateAdminAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (email.trim().toLowerCase() !== ADMIN_EMAIL) {
      setError(`Only the authorized admin email (${ADMIN_EMAIL}) can unlock the Admin Panel.`);
      return;
    }
    setLoading(true);
    try {
      await registerPassengerWithEmail({
        fullName: adminFullName.trim() || 'Operations Admin',
        email: email.trim(),
        phone: '',
        password,
      });
      setVerifyMsg(
        `Account created and a verification email was sent to ${ADMIN_EMAIL}. Click the link in your inbox, then click "Refresh Admin Status" below.`
      );
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email.trim()) {
      setError('Enter your email address first to receive a password reset link.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await sendPasswordReset(email);
      setResetSent(true);
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const needsAdminVerification =
    user &&
    user.email.toLowerCase() === ADMIN_EMAIL &&
    !firebaseUser?.emailVerified &&
    user.role !== 'admin';

  return (
    <div className="max-w-[1000px] mx-auto px-4 sm:px-8 py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      <div className="lg:col-span-6">
        <Card className="p-6 sm:p-8 space-y-6">
          <div>
            <h1 className="font-display text-2xl font-extrabold text-[#111111]">
              Sign in to Ride AI
            </h1>
            <p className="text-sm text-neutral-600 mt-1">
              Enter your email and password to access your rides, fare negotiations, and profile.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#f5f5f7] rounded-xl">
            <button
              type="button"
              onClick={() => {
                setMode('standard');
                setError(null);
              }}
              className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'standard' ? 'bg-white text-[#111111] shadow-sm' : 'text-neutral-600'
              }`}
            >
              Passenger / Driver
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('admin');
                setError(null);
                if (!email) setEmail(ADMIN_EMAIL);
              }}
              className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'admin' ? 'bg-white text-[#111111] shadow-sm' : 'text-neutral-600'
              }`}
            >
              Admin Access
            </button>
          </div>

          {needsAdminVerification && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3 text-xs text-amber-950">
              <p className="font-bold">Verify Admin Email ({ADMIN_EMAIL})</p>
              <p>
                Firebase requires email verification before granting Admin privileges to an email/password account. Check your inbox for the verification link, then click Refresh.
              </p>
              {verifyMsg && <p className="text-emerald-800 font-semibold">{verifyMsg}</p>}
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={loading}
                  onClick={() => {
                    setLoading(true);
                    void sendVerificationEmailToCurrent()
                      .then(() =>
                        setVerifyMsg(`Verification email sent to ${ADMIN_EMAIL}.`)
                      )
                      .catch((e) => setError(mapFirebaseAuthError(e)))
                      .finally(() => setLoading(false));
                  }}
                >
                  <Mail className="w-3.5 h-3.5" />
                  Send Verification Email
                </Button>
                <Button
                  size="sm"
                  variant="lime"
                  disabled={loading}
                  onClick={() => {
                    setLoading(true);
                    void reloadFirebaseUser()
                      .then((updated) => {
                        if (updated?.role === 'admin') {
                          onNavigate('/admin');
                        } else {
                          setError('Email is not verified yet. Please click the verification link in your email first.');
                        }
                      })
                      .catch((e) => setError(mapFirebaseAuthError(e)))
                      .finally(() => setLoading(false));
                  }}
                >
                  Refresh Admin Status
                </Button>
              </div>
            </div>
          )}

          {user && !needsAdminVerification ? (
            <div className="p-4 rounded-xl bg-[#f5f5f7] space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#111111]">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>Signed in as {user.full_name} ({user.role})</span>
              </div>
              <p className="text-xs text-neutral-600">{user.email}</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  className="flex-1"
                  onClick={() => redirectForRole(user.role, Boolean(driver))}
                >
                  Open Workspace
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => void logout()}
                >
                  Switch Account
                </Button>
              </div>
            </div>
          ) : mode === 'admin' ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[#f5f5f7] text-xs text-neutral-700 leading-relaxed">
                Sign in with the Admin account (<span className="font-mono font-semibold">{ADMIN_EMAIL}</span>) and password to open the Admin Console.
              </div>

              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setAdminTabAction('login');
                    setError(null);
                  }}
                  className={`font-semibold cursor-pointer ${
                    adminTabAction === 'login' ? 'text-[#111111] underline' : 'text-neutral-500'
                  }`}
                >
                  Existing Admin Login
                </button>
                <span className="text-neutral-300">|</span>
                <button
                  type="button"
                  onClick={() => {
                    setAdminTabAction('create');
                    setError(null);
                  }}
                  className={`font-semibold cursor-pointer ${
                    adminTabAction === 'create' ? 'text-[#111111] underline' : 'text-neutral-500'
                  }`}
                >
                  First-Time Admin Registration
                </button>
              </div>

              {adminTabAction === 'create' ? (
                <form onSubmit={handleCreateAdminAccount} className="space-y-4">
                  <div>
                    <Label htmlFor="admin-name">Admin Full Name</Label>
                    <Input
                      id="admin-name"
                      required
                      value={adminFullName}
                      onChange={(e) => setAdminFullName(e.target.value)}
                      placeholder="Alman Siddiqui"
                    />
                  </div>
                  <div>
                    <Label htmlFor="admin-email-reg">Admin Email</Label>
                    <Input
                      id="admin-email-reg"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={ADMIN_EMAIL}
                    />
                  </div>
                  <div>
                    <Label htmlFor="admin-pass-reg">Password (min 6 chars)</Label>
                    <Input
                      id="admin-pass-reg"
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                    />
                  </div>
                  {error && <p className="text-xs font-medium text-[#ba1a1a]">{error}</p>}
                  <Button type="submit" disabled={loading} className="w-full">
                    <Shield className="w-4 h-4" />
                    {loading ? 'Creating admin account…' : 'Create Admin Account'}
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <Label htmlFor="admin-email">Admin Email</Label>
                    <Input
                      id="admin-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={ADMIN_EMAIL}
                    />
                  </div>
                  <div>
                    <Label htmlFor="admin-password">Password</Label>
                    <Input
                      id="admin-password"
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                    />
                  </div>
                  {error && <p className="text-xs font-medium text-[#ba1a1a]">{error}</p>}
                  <Button type="submit" disabled={loading} className="w-full">
                    <Shield className="w-4 h-4" />
                    {loading ? 'Signing in…' : 'Sign In to Admin Panel'}
                  </Button>
                </form>
              )}
            </div>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <Label htmlFor="login-email">Email Address</Label>
                <Input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.pk"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <Label htmlFor="login-password">Password</Label>
                  <button
                    type="button"
                    onClick={() => void handleForgotPassword()}
                    className="text-xs text-neutral-600 hover:text-[#111111] hover:underline cursor-pointer mb-1.5"
                  >
                    Forgot password?
                  </button>
                </div>
                <Input
                  id="login-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>

              {resetSent && (
                <p className="text-xs font-medium text-emerald-700">
                  Password reset email sent to {email}. Check your inbox.
                </p>
              )}

              {error && <p className="text-xs font-medium text-[#ba1a1a]">{error}</p>}

              <Button type="submit" disabled={loading} className="w-full">
                <Lock className="w-4 h-4" />
                {loading ? 'Signing in…' : 'Sign In'}
              </Button>
            </form>
          )}

          <div className="pt-4 border-t border-black/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-600">
            <button
              type="button"
              onClick={() => onNavigate('/register')}
              className="font-semibold text-[#111111] hover:underline cursor-pointer"
            >
              Create Passenger Account
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/driver-register')}
              className="font-semibold text-[#111111] hover:underline cursor-pointer"
            >
              Register as Motorcycle Driver
            </button>
          </div>
        </Card>
      </div>

      {/* Platform Info Panel */}
      <div className="lg:col-span-6 space-y-4">
        <Card className="p-6 space-y-4 bg-[#f5f5f7]">
          <div>
            <p className="text-xs font-semibold text-neutral-500">Cloud Firestore · Lahore</p>
            <h2 className="font-display text-lg font-bold text-[#111111] mt-0.5">
              Real-Time Fare Negotiation & Dispatch
            </h2>
            <p className="text-xs text-neutral-600 mt-1 leading-relaxed">
              Your account, ride requests, driver counteroffers, and payment records persist directly in Cloud Firestore with real-time updates across passenger, driver, and admin dashboards.
            </p>
          </div>

          <div className="space-y-2.5">
            <div className="bg-white border border-black/[0.08] rounded-xl p-3.5">
              <p className="text-sm font-semibold text-[#111111]">Passenger Account & Booking</p>
              <p className="text-xs text-neutral-600 mt-0.5">
                Sign up with your email and password, choose any Lahore route on the map, get an AI fare recommendation, and negotiate offers live.
              </p>
            </div>
            <div className="bg-white border border-black/[0.08] rounded-xl p-3.5">
              <p className="text-sm font-semibold text-[#111111]">Motorcycle Driver Onboarding</p>
              <p className="text-xs text-neutral-600 mt-0.5">
                Create a driver account with your motorcycle model, registration plate, and license number for admin approval before going online.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2 pt-2 text-xs text-neutral-500">
            <Shield className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Secured by Firebase Email/Password Authentication and Cloud Firestore security rules.
            </span>
          </div>
        </Card>
      </div>
    </div>
  );
}

export function RegisterPage({ onNavigate }: AuthPageProps) {
  const { registerPassengerWithEmail } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      const signedIn = await registerPassengerWithEmail({
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password,
      });
      if (signedIn.role === 'admin') onNavigate('/admin');
      else onNavigate('/book');
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-[520px] mx-auto px-4 sm:px-8 py-12">
      <Card className="p-6 sm:p-8 space-y-6">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#111111]">
            Create Passenger Account
          </h1>
          <p className="text-sm text-neutral-600 mt-1">
            Register with your email and password to book motorcycle rides in Lahore.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor="reg-name">Full Name</Label>
            <Input
              id="reg-name"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Sana Tariq"
            />
          </div>
          <div>
            <Label htmlFor="reg-email">Email Address</Label>
            <Input
              id="reg-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="sana@example.pk"
            />
          </div>
          <div>
            <Label htmlFor="reg-phone">Phone Number</Label>
            <Input
              id="reg-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+92 300 1234567"
            />
          </div>
          <div>
            <Label htmlFor="reg-password">Password (minimum 6 characters)</Label>
            <Input
              id="reg-password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </div>

          {error && <p className="text-xs font-medium text-[#ba1a1a]">{error}</p>}

          <Button type="submit" disabled={loading} className="w-full">
            <User className="w-4 h-4" />
            {loading ? 'Creating account…' : 'Create Account & Book a Ride'}
          </Button>
        </form>

        <div className="pt-4 border-t border-black/[0.06] flex items-center justify-between text-xs text-neutral-600">
          <button type="button" onClick={() => onNavigate('/login')} className="hover:underline cursor-pointer">
            Already have an account? Sign in
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/driver-register')}
            className="font-semibold text-[#111111] hover:underline cursor-pointer"
          >
            Drive with Ride AI
          </button>
        </div>
      </Card>
    </div>
  );
}

export function DriverRegisterPage({ onNavigate }: AuthPageProps) {
  const { registerDriverWithEmail } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [motorcycleModel, setMotorcycleModel] = useState('');
  const [motorcycleRegistration, setMotorcycleRegistration] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [cnicNumber, setCnicNumber] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (motorcycleModel.trim().length < 2) {
      setError('Enter your motorcycle model (e.g., Honda CD 70).');
      return;
    }
    if (motorcycleRegistration.trim().length < 3) {
      setError('Enter a valid registration plate number.');
      return;
    }
    if (licenseNumber.trim().length < 4) {
      setError('Enter a valid motorcycle license number (at least 4 characters).');
      return;
    }

    setLoading(true);
    try {
      await registerDriverWithEmail({
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password,
        motorcycleModel: motorcycleModel.trim(),
        motorcycleRegistration: motorcycleRegistration.trim(),
        licenseNumber: licenseNumber.trim(),
        cnicNumber: cnicNumber.trim(),
      });
      onNavigate('/driver');
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-[640px] mx-auto px-4 sm:px-8 py-12">
      <Card className="p-6 sm:p-8 space-y-6">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#111111]">
            Become a Ride AI Motorcycle Driver
          </h1>
          <p className="text-sm text-neutral-600 mt-1">
            Create your driver account and submit your motorcycle details. An administrator will verify your application before you go online.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="drv-name">Full Name</Label>
              <Input
                id="drv-name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Kamran Siddiqui"
              />
            </div>
            <div>
              <Label htmlFor="drv-phone">Phone Number</Label>
              <Input
                id="drv-phone"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+92 321 5551234"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="drv-email">Email Address</Label>
              <Input
                id="drv-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="kamran@example.pk"
              />
            </div>
            <div>
              <Label htmlFor="drv-password">Password (minimum 6 characters)</Label>
              <Input
                id="drv-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-black/[0.06]">
            <p className="text-xs font-semibold text-neutral-700 mb-3">
              Motorcycle & Verification Details
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="drv-model">Motorcycle Model</Label>
                <Input
                  id="drv-model"
                  required
                  value={motorcycleModel}
                  onChange={(e) => setMotorcycleModel(e.target.value)}
                  placeholder="Honda CD 70 (2024)"
                />
              </div>
              <div>
                <Label htmlFor="drv-plate">Registration Plate</Label>
                <Input
                  id="drv-plate"
                  required
                  value={motorcycleRegistration}
                  onChange={(e) => setMotorcycleRegistration(e.target.value)}
                  placeholder="LEA-24-4410"
                />
              </div>
              <div>
                <Label htmlFor="drv-license">Motorcycle License Number</Label>
                <Input
                  id="drv-license"
                  required
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(e.target.value)}
                  placeholder="LHR-MC-10294"
                />
              </div>
              <div>
                <Label htmlFor="drv-cnic">CNIC Number (optional)</Label>
                <Input
                  id="drv-cnic"
                  value={cnicNumber}
                  onChange={(e) => setCnicNumber(e.target.value)}
                  placeholder="35202-1234567-1"
                />
              </div>
            </div>
          </div>

          {error && <p className="text-xs font-medium text-[#ba1a1a]">{error}</p>}

          <Button type="submit" disabled={loading} className="w-full">
            <Bike className="w-4 h-4" />
            {loading ? 'Submitting verification…' : 'Create Driver Account & Submit Verification'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
