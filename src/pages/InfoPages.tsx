import React, { useState } from 'react';
import { CheckCircle2, Mail, MapPin, ShieldCheck } from 'lucide-react';
import { Button, Card, Input, Label } from '../components/ui/Primitives';
import { submitContactMessageToFirestore } from '../lib/firestoreService';

export function AboutPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <div className="max-w-[1100px] mx-auto px-4 sm:px-8 py-12 space-y-10">
      <div className="space-y-4 max-w-2xl">
        <p className="text-xs font-semibold text-neutral-500">About Ride AI</p>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-[#111111]">
          Fair motorcycle mobility designed for Pakistan's cities.
        </h1>
        <p className="text-base text-neutral-600 leading-relaxed">
          Ride AI connects everyday commuters in Lahore with verified motorcycle drivers. Instead of opaque surge algorithms, we pair deterministic route economics with Gemini AI guidance and transparent two-sided fare negotiation.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="space-y-2">
          <h2 className="font-display text-base font-bold text-[#111111]">Real Driver Transport</h2>
          <p className="text-sm text-neutral-600 leading-relaxed">
            Ride AI is a passenger-with-driver motorcycle taxi platform—not a self-service bike rental or bicycle sharing app.
          </p>
        </Card>
        <Card className="space-y-2">
          <h2 className="font-display text-base font-bold text-[#111111]">Mutual Fare Agreement</h2>
          <p className="text-sm text-neutral-600 leading-relaxed">
            Passengers see an AI-verified PKR range and can adjust their offer; drivers can accept or counteroffer before dispatch locks.
          </p>
        </Card>
        <Card className="space-y-2">
          <h2 className="font-display text-base font-bold text-[#111111]">Accountable Operations</h2>
          <p className="text-sm text-neutral-600 leading-relaxed">
            Admins verify driver licenses, motorcycle plates, and CNIC records before drivers appear online for matching.
          </p>
        </Card>
      </div>

      <div className="flex flex-wrap gap-3">
        <Button onClick={() => onNavigate('/book')}>Book a Ride</Button>
        <Button variant="secondary" onClick={() => onNavigate('/driver-register')}>
          Register as a Driver
        </Button>
      </div>
    </div>
  );
}

export function HowItWorksPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const steps = [
    {
      num: '01.',
      title: 'Select Pickup & Destination on Google Maps',
      body: 'Use Google Places Autocomplete biased to Lahore, select a popular landmark, use your GPS location, or click directly on the map.',
    },
    {
      num: '02.',
      title: 'Calculate Two-Wheeler Route Metrics',
      body: 'Google Routes API computes exact route distance in kilometers and estimated travel minutes, displaying the route polyline cleanly on the map.',
    },
    {
      num: '03.',
      title: 'Request Hybrid AI Fare Recommendation',
      body: 'The server calculates a deterministic baseline fare in PKR from configured pricing settings and sends verified route and supply inputs to Gemini.',
    },
    {
      num: '04.',
      title: 'Propose Fare & Negotiate with Nearby Drivers',
      body: 'Send your offer to approved online drivers within range. Drivers can accept immediately or send a counteroffer—updated live without refreshing.',
    },
    {
      num: '05.',
      title: 'Atomic Driver Assignment & Live Tracking',
      body: 'Once both parties agree, a database transaction locks the ride to a single driver, tracks status from arrival to drop-off, and records payment and rating.',
    },
  ];

  return (
    <div className="max-w-[1000px] mx-auto px-4 sm:px-8 py-12 space-y-8">
      <div className="space-y-3">
        <p className="text-xs font-semibold text-neutral-500">How It Works</p>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-[#111111]">
          From route pin to agreed PKR fare
        </h1>
      </div>

      <div className="space-y-4">
        {steps.map((s) => (
          <Card key={s.num} className="flex flex-col sm:flex-row sm:items-start gap-4">
            <span className="font-mono text-sm font-bold text-[#111111] shrink-0 pt-0.5">
              {s.num}
            </span>
            <div>
              <h2 className="font-display text-lg font-bold text-[#111111]">{s.title}</h2>
              <p className="text-sm text-neutral-600 leading-relaxed mt-1">{s.body}</p>
            </div>
          </Card>
        ))}
      </div>

      <Button size="lg" onClick={() => onNavigate('/book')}>
        Try Booking Workflow Now
      </Button>
    </div>
  );
}

export function ContactPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (message.trim().length < 5) {
      setError('Please enter a message of at least 5 characters.');
      return;
    }
    setLoading(true);
    try {
      await submitContactMessageToFirestore({
        name: name.trim(),
        email: email.trim(),
        subject: subject.trim() || 'General Inquiry',
        message: message.trim(),
      });
      setSubmitted(true);
      setName('');
      setEmail('');
      setSubject('');
      setMessage('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-[1100px] mx-auto px-4 sm:px-8 py-12 grid grid-cols-1 lg:grid-cols-12 gap-10">
      <div className="lg:col-span-5 space-y-5">
        <p className="text-xs font-semibold text-neutral-500">Contact Support</p>
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#111111]">
          Reach the Ride AI Lahore operations desk
        </h1>
        <p className="text-sm text-neutral-600 leading-relaxed">
          Questions about driver onboarding, fare pricing rules, or a completed trip? Send a message and our local team will review it in the admin console.
        </p>

        <div className="space-y-3 pt-2 text-sm text-neutral-700">
          <div className="flex items-center gap-3">
            <MapPin className="w-4 h-4 text-[#111111]" />
            <span>Gulberg III, Lahore, Pakistan</span>
          </div>
          <div className="flex items-center gap-3">
            <Mail className="w-4 h-4 text-[#111111]" />
            <span>support@rideai.pk</span>
          </div>
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-4 h-4 text-[#111111]" />
            <span>24/7 Trip Safety & Verification Desk</span>
          </div>
        </div>
      </div>

      <div className="lg:col-span-7">
        <Card className="p-6 sm:p-8">
          {submitted ? (
            <div className="space-y-4 py-6">
              <CheckCircle2 className="w-8 h-8 text-emerald-600" />
              <h2 className="font-display text-xl font-bold text-[#111111]">
                Message received
              </h2>
              <p className="text-sm text-neutral-600">
                Your inquiry has been logged in our system. We will respond via email shortly.
              </p>
              <Button variant="secondary" onClick={() => setSubmitted(false)}>
                Send another message
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="contact-name">Full Name</Label>
                  <Input
                    id="contact-name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ali Hassan"
                  />
                </div>
                <div>
                  <Label htmlFor="contact-email">Email Address</Label>
                  <Input
                    id="contact-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ali@example.pk"
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="contact-subject">Subject</Label>
                <Input
                  id="contact-subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Driver verification or trip inquiry"
                />
              </div>

              <div>
                <Label htmlFor="contact-message">Message</Label>
                <textarea
                  id="contact-message"
                  required
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="How can we help?"
                  className="w-full p-4 rounded-xl bg-[#f5f5f7] border border-transparent text-sm text-[#111111] placeholder:text-neutral-500 transition-colors focus:bg-white focus:border-[#111111] focus:outline-none"
                />
              </div>

              {error && <p className="text-xs font-medium text-[#ba1a1a]">{error}</p>}

              <Button type="submit" disabled={loading} className="w-full sm:w-auto">
                {loading ? 'Sending…' : 'Send Message'}
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
