import { useEffect, lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { Marketplace } from './pages/Marketplace';
import { MotionConfig, motion } from 'motion/react';
import { AuthProvider } from './lib/auth';
import { EASE, DUR } from './lib/motion';
import { CartProvider } from './lib/cart';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';

import { ScrollToTop } from './components/ScrollToTop';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Loading } from './components/Loading';
import { CookieConsent } from './components/CookieConsent';
import { PhoneCapturePrompt } from './components/PhoneCapturePrompt';
import { ServiceNotice } from './components/ServiceNotice';
import { FavoritesSync } from './components/FavoritesSync';
import { useConsent } from './lib/cookieConsent';
import { initAnalytics, trackPageview } from './lib/analytics';
import { AdminBar } from './components/AdminBar';
import { ADMIN_ORIGIN, isAdminHost } from './lib/adminHost';

// Route-level code splitting. The entry bundle was 917 KB, and a first-time
// visitor on mobile data was downloading the admin console, checkout and the
// listing form before the feed could paint. Only the marketplace - which is
// "/" - is eager; everything else arrives when its route does.
const ProductPage = lazy(() => import('./pages/ProductPage').then((m) => ({ default: m.ProductPage })));
const NotFound = lazy(() => import('./pages/NotFound').then((m) => ({ default: m.NotFound })));
const Sell = lazy(() => import('./pages/Sell').then((m) => ({ default: m.Sell })));
const Admin = lazy(() => import('./pages/Admin').then((m) => ({ default: m.Admin })));
const Returns = lazy(() => import('./pages/Returns').then((m) => ({ default: m.Returns })));
const Privacy = lazy(() => import('./pages/Privacy').then((m) => ({ default: m.Privacy })));
const Trademark = lazy(() => import('./pages/Trademark').then((m) => ({ default: m.Trademark })));
const Condition = lazy(() => import('./pages/Condition').then((m) => ({ default: m.Condition })));
const Checkout = lazy(() => import('./pages/Checkout').then((m) => ({ default: m.Checkout })));
const About = lazy(() => import('./pages/About').then((m) => ({ default: m.About })));
const Mission = lazy(() => import('./pages/Mission').then((m) => ({ default: m.Mission })));
const Contact = lazy(() => import('./pages/Contact').then((m) => ({ default: m.Contact })));
const TrackOrder = lazy(() => import('./pages/TrackOrder').then((m) => ({ default: m.TrackOrder })));
const PossessionCheck = lazy(() => import('./pages/PossessionCheck').then((m) => ({ default: m.PossessionCheck })));
const SellerPortal = lazy(() => import('./pages/SellerPortal').then((m) => ({ default: m.SellerPortal })));
const Account = lazy(() => import('./pages/Account').then((m) => ({ default: m.Account })));
const Faq = lazy(() => import('./pages/Faq').then((m) => ({ default: m.Faq })));
const ShippingPolicy = lazy(() => import('./pages/ShippingPolicy').then((m) => ({ default: m.ShippingPolicy })));
const SellerPolicy = lazy(() => import('./pages/SellerPolicy').then((m) => ({ default: m.SellerPolicy })));
const VendorOfferPage = lazy(() => import('./pages/VendorOffer').then((m) => ({ default: m.VendorOfferPage })));
const Hub = lazy(() => import('./pages/Hub').then((m) => ({ default: m.Hub })));
const RefundPolicy = lazy(() => import('./pages/RefundPolicy').then((m) => ({ default: m.RefundPolicy })));
const BuyerProtection = lazy(() => import('./pages/BuyerProtection').then((m) => ({ default: m.BuyerProtection })));
const Terms = lazy(() => import('./pages/Terms').then((m) => ({ default: m.Terms })));
const GrievanceOfficer = lazy(() => import('./pages/GrievanceOfficer').then((m) => ({ default: m.GrievanceOfficer })));
const AuthCallback = lazy(() => import('./pages/AuthCallback').then((m) => ({ default: m.AuthCallback })));
const ResetPassword = lazy(() => import('./pages/ResetPassword').then((m) => ({ default: m.ResetPassword })));
const Cart = lazy(() => import('./pages/Cart').then((m) => ({ default: m.Cart })));
const Sold = lazy(() => import('./pages/Sold').then((m) => ({ default: m.Sold })));
const AccountHome = lazy(() => import('./pages/AccountHome').then((m) => ({ default: m.AccountHome })));

// An old address, sent on to its new one with its query intact: links in
// emails already sent (/vendor-portal?tab=tools, /track-order?order=...) keep
// working.
function KeepSearch({ to }: { to: string }) {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: to, search, hash }} replace />;
}


// Keying by pathname remounts the boundary (clearing any caught error) the
// moment the user navigates to a different route, instead of leaving them
// stuck on the fallback until a manual reload.
function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const location = useLocation();
  return <ErrorBoundary key={location.pathname}>{children}</ErrorBoundary>;
}

// Every page arrives rather than cutting in. With ScrollToTop putting the new
// page at the top before it is painted, a hard cut is the one thing left that
// makes a navigation feel like a jolt: the whole screen changes at once with
// nothing to say it was a move. A short fade is enough to read as one
// movement, and it lands inside BrandKit's step band, not the entrance band,
// because going to the next page is a continuation of what the reader is
// already doing.
//
// Opacity only, deliberately. A transform here would make this div the
// containing block for every `position: fixed` thing inside a page - the
// phone's filter sheet, the auth modal, the cookie bar - which would pin
// them somewhere up the document instead of to the viewport. Opacity makes a
// stacking context, which is harmless, and none at all once it reaches 1.
//
// It mounts inside RoutedErrorBoundary, which is keyed on the pathname, so
// the fade restarts on every page without a key of its own. A query string
// change (setting a filter) is not a new pathname, so the grid redraws
// without the page fading underneath it.
function PageFade({ children }: { children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: DUR.step, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

// Reject actually disables Analytics/Speed Insights/PostHog - it isn't
// decorative. All stay off until a choice is made (no analytics-before-consent).
function ConsentedAnalytics() {
  const [consent] = useConsent();
  const accepted = consent === 'accepted';

  // PostHog is only loaded (and only ever collects) after acceptance.
  useEffect(() => {
    if (accepted) initAnalytics();
  }, [accepted]);

  if (!accepted) return null;
  return (
    <>
      <Analytics />
      <SpeedInsights />
      <PageviewTracker />
    </>
  );
}

// Single place that reports SPA route changes to PostHog. Rendered only inside
// the consented tree, so it cannot fire before consent.
function PageviewTracker() {
  const { pathname } = useLocation();
  useEffect(() => { trackPageview(pathname); }, [pathname]);
  return null;
}

// Every page of the shop. Shared by the shop's host and the admin host, where
// they are the preview an operator browses as a buyer or a vendor.
const shopRoutes = (
  <>
    {/* Home *is* browse. Both paths render the same feed so existing
        /browse links (and every filter query string on them) keep
        working, with no "landing page" in between. */}
    <Route path="/" element={<Marketplace />} />
    <Route path="/browse" element={<Marketplace />} />
    <Route path="/product/:id" element={<ProductPage />} />
    <Route path="/item/:sku" element={<ProductPage />} />
    <Route path="/sell" element={<Sell />} />
    <Route path="/returns" element={<Returns />} />
    <Route path="/privacy" element={<Privacy />} />
    <Route path="/trademark-notice" element={<Trademark />} />
    <Route path="/trademark" element={<Navigate to="/trademark-notice" replace />} />
    <Route path="/conditions-guide" element={<Condition />} />
    <Route path="/condition" element={<Navigate to="/conditions-guide" replace />} />
    <Route path="/grievance-officer" element={<GrievanceOfficer />} />
    <Route path="/cart" element={<Cart />} />
    <Route path="/sold" element={<Sold />} />
    <Route path="/checkout" element={<Checkout />} />
    <Route path="/checkout/:id" element={<Checkout />} />
    <Route path="/about" element={<About />} />
    <Route path="/our-mission" element={<Mission />} />
    <Route path="/contact" element={<Contact />} />
    <Route path="/account/orders" element={<TrackOrder />} />
    <Route path="/track-order" element={<KeepSearch to="/account/orders" />} />
    {/* Reached from a possession-check email. No auth: the token in the
        path is the authorisation, and a login here would turn a
        one-tap answer into a chore nobody does. */}
    <Route path="/possession/:token" element={<PossessionCheck />} />
    <Route path="/account/items" element={<SellerPortal />} />
    <Route path="/account/payouts" element={<SellerPortal view="payouts" />} />
    <Route path="/vendor-portal" element={<KeepSearch to="/account/items" />} />
    <Route path="/offer/:listingId" element={<VendorOfferPage />} />
    <Route path="/hub" element={<Hub />} />
    {/* Old public URLs. Kept as redirects so links already shared, and
        anything search engines have indexed, still land somewhere. */}
    <Route path="/seller-portal" element={<KeepSearch to="/account/items" />} />
    <Route path="/account" element={<AccountHome />} />
    <Route path="/account/profile" element={<Account />} />
    <Route path="/faq" element={<Faq />} />
    <Route path="/shipping-policy" element={<ShippingPolicy />} />
    <Route path="/how-it-works" element={<SellerPolicy />} />
    <Route path="/vendor-policy" element={<Navigate to="/how-it-works" replace />} />
    <Route path="/seller-policy" element={<Navigate to="/how-it-works" replace />} />
    <Route path="/refund-policy" element={<RefundPolicy />} />
    <Route path="/buyer-protection" element={<BuyerProtection />} />
    <Route path="/terms" element={<Terms />} />
    <Route path="/auth/callback" element={<AuthCallback />} />
    <Route path="/reset-password" element={<ResetPassword />} />
  </>
);

// On the shop's host, /admin belongs to the admin host once that exists
// (VITE_ADMIN_ORIGIN), so an operator is sent across, to the same page.
function AdminRoute() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    if (ADMIN_ORIGIN) window.location.replace(`${ADMIN_ORIGIN}${pathname}${search}`);
  }, [pathname, search]);
  return ADMIN_ORIGIN ? null : <Admin />;
}

// admin.zarketplace.com: the console is the home page, under a black admin
// bar instead of the shop's header, and the shop is there only as a preview.
function AdminHostApp() {
  useEffect(() => {
    document.documentElement.style.backgroundColor = '#000';
    document.querySelector('meta[name="robots"]')?.setAttribute('content', 'noindex, nofollow');
  }, []);
  return (
    // One place that gives every animation in the product BrandKit's
    // signature easing, so a component has to opt out rather than remember
    // to opt in. reducedMotion="user" is the accessibility half: with the OS
    // setting on, Motion drops transforms and keeps opacity, which turns the
    // whole site still without any component knowing about it.
    <MotionConfig reducedMotion="user" transition={{ duration: DUR.entrance, ease: EASE }}>
    <Router>
      <AuthProvider>
      <CartProvider>
      <ScrollToTop />
      <div className="flex min-h-screen flex-col bg-white font-sans text-black selection:bg-black selection:text-white overflow-x-clip">
        <AdminBar />
        <main className="flex-1">
          <RoutedErrorBoundary>
          <Suspense fallback={<div className="min-h-screen bg-black pt-40 text-white [&_button]:bg-white [&_button]:text-black" aria-busy="true"><Loading delayMs={400} /></div>}>
          <PageFade>
          <Routes>
            <Route path="/" element={<Navigate to="/admin/today" replace />} />
            <Route path="/admin/*" element={<Admin />} />
            {shopRoutes}
            <Route path="*" element={<NotFound />} />
          </Routes>
          </PageFade>
          </Suspense>
          </RoutedErrorBoundary>
        </main>
      </div>
      </CartProvider>
      </AuthProvider>
    </Router>
    </MotionConfig>
  );
}

// The pages people go to next, fetched once the first page has settled, so
// opening an item, the cart or the account draws at once instead of first
// downloading its code. Skipped when the browser asks to save data.
function prefetchRoutes() {
  const conn = (navigator as any).connection;
  if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType ?? '')) return;
  const idle = (window as any).requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 1500));
  idle(() => {
    void import('./pages/ProductPage');
    void import('./pages/Cart');
    void import('./pages/Sell');
    void import('./pages/AccountHome');
    void import('./pages/SellerPortal');
    void import('./pages/TrackOrder');
    void import('./pages/Checkout');
  });
}

function RoutePrefetch() {
  useEffect(() => {
    const start = () => setTimeout(prefetchRoutes, 1200);
    if (document.readyState === 'complete') { const t = start(); return () => clearTimeout(t); }
    window.addEventListener('load', start, { once: true });
    return () => window.removeEventListener('load', start);
  }, []);
  return null;
}

export default function App() {
  if (isAdminHost) return <AdminHostApp />;
  return (
    // One place that gives every animation in the product BrandKit's
    // signature easing, so a component has to opt out rather than remember
    // to opt in. reducedMotion="user" is the accessibility half: with the OS
    // setting on, Motion drops transforms and keeps opacity, which turns the
    // whole site still without any component knowing about it.
    <MotionConfig reducedMotion="user" transition={{ duration: DUR.entrance, ease: EASE }}>
    <Router>
      <AuthProvider>
      <CartProvider>
      <FavoritesSync />
      <ScrollToTop />
      <RoutePrefetch />
      {/* A column that is at least a screen tall, with the page taking the
          spare height, so a short page (an empty cart, a sign-in gate) keeps
          its footer at the bottom of the screen instead of halfway up it. */}
      <div className="flex min-h-screen flex-col bg-white font-sans text-black selection:bg-black selection:text-white overflow-x-clip">
        {/* The first thing a keyboard reaches on every page, and invisible
            until it is reached. Without it the only way past the header was
            to tab through the wordmark, Shop, Sell to us, Sign in, Get an
            offer and the cart, on every page, before touching the thing you
            came for. WCAG 2.4.1, and the cheapest good turn on the site. */}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:bg-black focus:px-6 focus:py-3 focus:text-[11px] focus:font-black focus:uppercase focus:tracking-widest focus:text-white focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-black"
        >
          Skip to content
        </a>
        <Navbar />
        <main id="main" tabIndex={-1} className="flex-1">
          <RoutedErrorBoundary>
          {/* Reserve more than two viewports while a route chunk loads. At
              80vh the footer sat on screen and was then shoved down as the real
              page mounted, which is where most of the site's layout shift came
              from. Below the fold, the same growth costs nothing. */}
          {/* The spinner waits 400ms, so a quick load shows nothing, and after
              ten seconds it asks for a reload instead of spinning forever. */}
          <Suspense fallback={<div className="min-h-[220vh] pt-40" aria-busy="true"><Loading delayMs={400} /></div>}>
          <PageFade>
          <Routes>
            {shopRoutes}
            <Route path="/admin/*" element={<AdminRoute />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
          </PageFade>
          </Suspense>
          </RoutedErrorBoundary>
        </main>

        <Footer />
        <CookieConsent />
        {/* Only renders for a signed-in account with no phone on file, which
            in practice means Google signups. Phone becomes the login identity
            once OTP lands, so the gap has to close before then. */}
        <PhoneCapturePrompt />
        {/* The backlog apology. Five seconds after arrival, once per device,
            and again on /sell because that is where the people it is about
            are. It renders inside the Router because it reads the route. */}
        <ServiceNotice />
        {/* Asked once per device, before sign-up: the GST state rule has to be
            understandable to a first-time visitor who has no account. */}
      </div>
      </CartProvider>
      </AuthProvider>
      <ConsentedAnalytics />
    </Router>
    </MotionConfig>
  );
}
