---
name: Kinetic Neo-Mobility
colors:
  surface: '#fcf9f8'
  surface-dim: '#dcd9d9'
  surface-bright: '#fcf9f8'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f6f3f2'
  surface-container: '#f0eded'
  surface-container-high: '#eae7e7'
  surface-container-highest: '#e5e2e1'
  on-surface: '#1b1b1c'
  on-surface-variant: '#444748'
  inverse-surface: '#303030'
  inverse-on-surface: '#f3f0ef'
  outline: '#747878'
  outline-variant: '#c4c7c7'
  surface-tint: '#5f5e5e'
  primary: '#000000'
  on-primary: '#ffffff'
  primary-container: '#1c1b1b'
  on-primary-container: '#858383'
  inverse-primary: '#c8c6c5'
  secondary: '#486800'
  on-secondary: '#ffffff'
  secondary-container: '#b7f249'
  on-secondary-container: '#4b6c00'
  tertiary: '#000000'
  on-tertiary: '#ffffff'
  tertiary-container: '#002113'
  on-tertiary-container: '#009668'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#e5e2e1'
  primary-fixed-dim: '#c8c6c5'
  on-primary-fixed: '#1c1b1b'
  on-primary-fixed-variant: '#474646'
  secondary-fixed: '#baf54c'
  secondary-fixed-dim: '#9fd830'
  on-secondary-fixed: '#131f00'
  on-secondary-fixed-variant: '#354e00'
  tertiary-fixed: '#6ffbbe'
  tertiary-fixed-dim: '#4edea3'
  on-tertiary-fixed: '#002113'
  on-tertiary-fixed-variant: '#005236'
  background: '#fcf9f8'
  on-background: '#1b1b1c'
  surface-variant: '#e5e2e1'
typography:
  display-hero:
    fontFamily: Inter
    fontSize: 48px
    fontWeight: '800'
    lineHeight: 52px
    letterSpacing: -0.03em
  headline-lg:
    fontFamily: Inter
    fontSize: 36px
    fontWeight: '700'
    lineHeight: 40px
    letterSpacing: -0.025em
  headline-lg-mobile:
    fontFamily: Inter
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 32px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: '700'
    lineHeight: 28px
    letterSpacing: -0.02em
  headline-sm:
    fontFamily: Inter
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 24px
    letterSpacing: -0.015em
  title-md:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 22px
    letterSpacing: -0.01em
  body-lg:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '500'
    lineHeight: 24px
    letterSpacing: -0.005em
  body-md:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
    letterSpacing: 0em
  body-sm:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 16px
    letterSpacing: 0.005em
  label-numeric:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '600'
    lineHeight: 18px
    letterSpacing: 0.02em
  badge-tech:
    fontFamily: Inter
    fontSize: 11px
    fontWeight: '700'
    lineHeight: 12px
    letterSpacing: 0.06em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1rem
  gutter-mobile: 0.75rem
  margin: 2rem
  margin-mobile: 1rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
  space-2xl: 3rem
---

## Brand & Style

This design system defines an AI-powered two-wheeled mobility platform engineered for speed, high transaction frequency, and precision matching. Combining the structural ergonomics of premier ride-hailing networks with the razor-sharp visual clarity of modern fintech, the interface projects velocity, immediate comprehension, and machine-driven certainty.

### Brand Personality & Emotional Impact
- **Dynamic Authority:** Unwavering reliability under real-world street conditions; high legibility under harsh sunlight and one-handed operation.
- **Algorithmic Edge:** Machine intelligence is not obscured—it is manifested through precise confidence scores, dynamic batching metrics, and telemetry indicators that inspire total trust in dispatch decisions.
- **Frictionless Velocity:** Micro-interactions feel swift and spring-loaded, mirroring the agility of urban motorcycle navigation.

### Design Movement: High-Contrast Modern Tech
The aesthetic fuses ultra-clean minimalism with high-visibility kinetic accents. Deep monochromatic structural foundations are punctuated by an energetic high-visibility lime, ensuring key dispatch actions, route states, and machine decisions visually detonate against neutral surfaces.

## Colors

The palette leverages extreme value contrasts to prioritize quick scans, actionable touch targets, and critical system telemetry.

### Core Application Rules
- **Deep Black (`#111111`):** Primary command anchor. Used for high-emphasis buttons, active navigational bars, core data readouts, and top-level typography.
- **Electric Lime (`#B8F34A`):** The kinetic pulse. Reserved strictly for primary AI matches, active trip highlights, dynamic surge or discount badges, and affirmative primary CTA focus states. Never diluted into large wash backgrounds; utilized as a focused visual laser.
- **Charcoal Neutral (`#1E1E1E`):** Structural framework. Drives secondary button fills, dark-mode toggle states, and dense data card borders.
- **Pure White (`#FFFFFF`) & Cool Light Gray (`#F5F5F7`):** Primary canvas and nested surface layering. `#F5F5F7` separates operational zones, bottom-sheet backings, and filter groups without introducing visual clutter.
- **Accent Emerald (`#10B981`):** Telemetry verified status, successful driver lock-in, completed payments, and top-tier AI confidence metrics (>95%).
- **Warning Amber (`#F59E0B`):** Impending pickup timeouts, high congestion delays, and helmet verification reminders.

## Typography

Inter handles all typographic roles to preserve zero-latency rendering and maximum numerical clarity across transactional panels.

### Typographic Rhythm & Utility
- **Numerical Tabular Alignment:** Financial amounts, arrival countdowns, and AI match percentages must utilize `font-feature-settings: "tnum" 1, "cv05" 1` to prevent jitter during live updates.
- **Negative Tracking on Display Elements:** Tight letter-spacing on headlines creates a dense, technical silhouette typical of cutting-edge automotive dashboards.
- **Technical Badges:** `badge-tech` operates in full uppercase with expanded tracking for instantaneous detection on transit cards and vehicle hardware indicators.

## Layout & Spacing

The spatial engine strictly adheres to an 8pt modular scale, prioritizing ergonomic thumb placement and quick dismissibility.

### Grid & Form Factors
- **Mobile (Handheld Primary, 320px–480px):** Single-column stacked fluid structure. Margins lock to `1rem` (`margin-mobile`), with critical vehicle dispatch and ride tier selectors contained in persistent, drag-expandable bottom sheets. Minimum tap target height is 48px.
- **Tablet / Mounted Navigation (481px–1024px):** 6-column split layout with `gutter: 1rem`. Left 4 columns host the live spatial map canvas; right 2 columns dock algorithmic route options, telemetry, and match queues.
- **Desktop / Dispatch Ops (1025px+):** 12-column fixed grid with a max-width of 1440px and `margin: 2rem`. Designed for control center monitoring, multi-driver heatmaps, and financial analytics.

### Layout Principles
- Use `space-xs` and `space-sm` for dense tabular pairing (e.g., confidence badges attached to driver profile pictures).
- Use `space-md` for standard card padding and vertical separation between vehicle classes.
- Use `space-lg` to isolate the final booking confirmation CTA container from modular card groups.

## Elevation & Depth

Visual hierarchy combines tonal surface differentiation with directional, micro-diffused ambient drop shadows. Surfaces feel suspended over the map canvas rather than isolated in heavy drop-shadows.

### Elevation Architecture
- **Surface Level 0 (Ground/Map Canvas):** The base map or raw background layer.
- **Surface Level 1 (Card Neutral):** `#FFFFFF` layered on `#F5F5F7` background. Defined by a soft outer boundary: `box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04), 0 1px 2px rgba(0, 0, 0, 0.02)`.
- **Surface Level 2 (Floating Floating Sheets & Panels):** High-interaction cards and sheet components. Multiplied ambient shadow: `box-shadow: 0 12px 32px -4px rgba(17, 17, 17, 0.08), 0 4px 12px -2px rgba(17, 17, 17, 0.04)`.
- **Surface Level 3 (Modals & Urgent Ride Alerts):** High-priority confirmation dialogs: `box-shadow: 0 24px 48px -8px rgba(17, 17, 17, 0.16)`.

### Precision Glows & Low-Contrast Borders
- Cards feature a structural inner-stroke: `1px solid rgba(17, 17, 17, 0.06)`.
- AI Smart Match cards feature a subtle localized radial inner highlight using Electric Lime: `box-shadow: inset 0 0 0 1.5px #B8F34A, 0 8px 24px -4px rgba(184, 243, 74, 0.25)`.

## Shapes

The geometry uses a balanced modern radius scheme to convey high-end consumer technology while retaining crisp alignment across data dense views.

### Corner Radius Standards
- **Standard Cards & Modules (`rounded-2xl`):** Configured to `1rem` (16px) for bottom sheets, ride tier containers, and ETA tracking panels.
- **Controls & Buttons:** Primary buttons and search fields use `0.75rem` (12px) to communicate actionable stability.
- **Pill Badges & AI Chips:** Fully rounded (`9999px`) to create distinction against structural rectangular cards.
- **Data Points & Nested Avatars:** Vehicle asset previews and micro-metrics inherit `0.5rem` (8px).

## Components

### Buttons
- **Primary CTA (Ride Confirm / Book Now):** Background `#111111`, Text `#FFFFFF`, height `56px`, corner radius `12px`. Hover/Active: Background `#1E1E1E` with micro-scale depression (`scale(0.98)`).
- **AI Accelerated CTA (Smart Dispatch):** Background `#B8F34A`, Text `#111111`, font weight `700`. Employs high-contrast tactile feedback on press.
- **Secondary / Utility Button:** Background `#F5F5F7`, Text `#111111`, border `1px solid rgba(17, 17, 17, 0.08)`.

### Precision Badges & AI Chips
- **Smart Match Badge:** Pill-shaped, background `#111111`, foreground `#B8F34A`. Prefixed with an algorithmic spark icon, typography locked to `badge-tech`.
- **AI Confidence Tag:** Background `rgba(16, 185, 129, 0.12)`, text `#10B981`, border `1px solid rgba(16, 185, 129, 0.25)`. Renders deterministic output (e.g., `98.4% MATCH`).

### Cards & Vehicle Selectors
- **Default Card:** `#FFFFFF` background, `16px` border radius, `1px solid rgba(17, 17, 17, 0.06)` outline, `space-md` internal padding.
- **Selected Vehicle Tier Card:** `#FFFFFF` background, layered with an exterior outline of `2px solid #111111`, accompanied by an ambient shadow to signal elevation above unselected classes.

### Input Fields (Pickup & Drop-off)
- **Container:** Height `52px`, background `#F5F5F7`, border `1px solid transparent`, corner radius `12px`.
- **Focus State:** Background `#FFFFFF`, border `1.5px solid #111111`, with instantaneous removal of placeholder text.
- **Wayfinding Indicators:** Pickup node utilizes a solid `#111111` circle; Destination uses an `#B8F34A` square bordered by `#111111`.

### Telemetry & Ride Progress Bars
- Continuous route-tracking segments use a two-tone track: base line `#F5F5F7`, filled progression `#111111`, dynamic motorcycle position marker anchored with an `#B8F34A` ambient highlight ring.