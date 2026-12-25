import { CookingPot } from "lucide-react";

const TRUST_BADGES = ["Tailored macros", "Fresh local ingredients", "Effortless daily tracking"];

export function AuthSplitShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-[#faf9f6] lg:grid lg:grid-cols-12">
      <aside className="hidden lg:flex lg:col-span-5 bg-gradient-to-br from-[#064e3b] via-[#047857] to-[#115e59] text-white p-10 flex-col justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-white/15 rounded-lg flex items-center justify-center">
            <CookingPot className="w-5 h-5 text-white" aria-hidden="true" />
          </div>
          <span className="text-xl font-bold tracking-tight">Meal Prep</span>
        </div>
        <div>
          <h2 className="text-4xl font-bold leading-tight max-w-md">
            Personalized weekly nutrition, prepped for your goals.
          </h2>
          <p className="mt-4 text-emerald-50/80 max-w-md">
            Meals planned around your targets, cooked fresh and delivered, with a simple diary to
            keep you on track.
          </p>
          <ul className="mt-8 flex flex-wrap gap-2">
            {TRUST_BADGES.map((b) => (
              <li
                key={b}
                className="px-3 py-1.5 rounded-full text-sm bg-white/10 border border-white/20 backdrop-blur-sm"
              >
                {b}
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <main className="lg:col-span-7 flex items-center justify-center p-4 sm:p-8 min-h-dvh lg:min-h-0">
        <div className="w-full flex flex-col items-center">
          <div className="lg:hidden flex items-center gap-3 mb-6">
            <div className="w-10 h-10 bg-emerald-700 rounded-lg flex items-center justify-center">
              <CookingPot className="w-5 h-5 text-white" aria-hidden="true" />
            </div>
            <span className="text-xl font-bold text-stone-900">Meal Prep</span>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
