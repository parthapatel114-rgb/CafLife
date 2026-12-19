import { useState } from "react";
import { ArrowRight, Clock3 } from "lucide-react";
import { Button } from "./ui/button";
import { CoffeeArt, DrinkIcon } from "./coffee-art";
import { doseAt, presets } from "@/lib/model";

export function Welcome({
  configured,
  busy,
  login,
  preview,
}: {
  configured: boolean;
  busy: boolean;
  login: () => void;
  preview: () => void;
}) {
  const [choice, setChoice] = useState(presets[0]),
    [hours, setHours] = useState(6);
  const mg = Math.round(doseAt(choice.perServing, hours));
  return (
    <>
      <section className="welcome">
        <div className="intro">
          <p className="kicker">Personal caffeine tracker</p>
          <h1>
            How long does your <em>coffee last?</em>
          </h1>
          <p>
            Log your drinks, see how much caffeine is still active, and check what might be left at
            bedtime.
          </p>
          <div className="welcome-actions">
            {configured && (
              <Button className="primary" onClick={login} disabled={busy}>
                Continue with Google <ArrowRight />
              </Button>
            )}
            <Button variant="outline" onClick={preview}>
              Try sample
            </Button>
          </div>
          <small>
            {configured
              ? "No account needed for the sample. Changes are temporary."
              : "Account sync is unavailable. You can still try the sample."}
          </small>
        </div>
        <CoffeeArt />
      </section>
      <section className="taster card" aria-labelledby="taster-title">
        <div>
          <h2 id="taster-title">Try an estimate</h2>
          <p className="section-description">Choose one serving and move the slider.</p>
          <div className="drink-options">
            {presets.slice(0, 3).map((item) => (
              <button
                key={item.id}
                aria-pressed={choice.id === item.id}
                onClick={() => setChoice(item)}
              >
                <DrinkIcon drink={item} />
                <span>
                  {item.name}
                  <small>{item.perServing} mg</small>
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="taster-output">
          <div className="row">
            <label htmlFor="hours">
              <Clock3 size={17} /> After {hours} {hours === 1 ? "hour" : "hours"}
            </label>
            <strong>
              {mg} mg <small>active</small>
            </strong>
          </div>
          <input
            id="hours"
            type="range"
            min="1"
            max="24"
            step="1"
            value={hours}
            aria-valuetext={`${hours} ${hours === 1 ? "hour" : "hours"}, about ${mg} milligrams active`}
            onChange={(e) => setHours(Number(e.target.value))}
          />
          <p className="small">Estimate for {choice.serving} with a 5-hour half-life.</p>
        </div>
      </section>
    </>
  );
}
