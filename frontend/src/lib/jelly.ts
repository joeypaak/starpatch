/**
 * Moves something that stretches a little on the way, like soft jelly.
 *
 * Two points do the work. The `center` goes where it should: under the pointer
 * while dragging, or to a target after that. The `tail` follows the center and
 * never passes it. The distance between the two is how far it stretches, so it
 * is longer while it moves and gets its own size back when it stops. Nothing
 * swings back and forth.
 */
const PULL = 20; // how strongly the center is pulled to its target
const CATCH_UP = 18; // how quickly the tail follows; higher = less stretch

const STEP = 1 / 240; // seconds; small steps keep the movement exact

export class Jelly {
  private center = 0;
  private speed = 0; // px per second
  private tail = 0;
  private goal = 0;
  private held = false;
  private limit = 0; // px; the stretch gets close to this but never past it
  private frame = 0; // id of the scheduled frame; 0 = standing still
  private lastTime = 0;

  constructor(
    /** Called for every frame. `stretch` is positive when moving right. */
    private readonly draw: (center: number, stretch: number) => void,
    /** Called when it has arrived. */
    private readonly onRest: () => void,
  ) {}

  /** Whether it is held or still on its way. */
  get busy(): boolean {
    return this.held || this.frame !== 0;
  }

  /** Puts it somewhere without any movement. */
  reset(center: number) {
    this.stop();
    this.center = this.tail = this.goal = center;
    this.speed = 0;
  }

  /** The pointer has it, and is here now. */
  hold(center: number, limit: number) {
    this.held = true;
    this.goal = center;
    this.limit = limit;
    this.start();
  }

  /** Lets it glide to `goal`, starting with the speed it has. */
  glideTo(goal: number, limit: number) {
    this.held = false;
    this.goal = goal;
    this.limit = limit;
    // Any faster than this and it would shoot past the goal and come back.
    const fastest = PULL * (goal - this.center);
    this.speed =
      fastest > 0
        ? Math.min(fastest, Math.max(0, this.speed))
        : Math.max(fastest, Math.min(0, this.speed));
    this.start();
  }

  stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.held = false;
  }

  private start() {
    if (this.frame) return;
    this.lastTime = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number) => {
    // At most 1/30 s, so nothing leaps after the app was busy or hidden.
    const seconds = Math.min(1 / 30, Math.max(STEP, (now - this.lastTime) / 1000));
    this.lastTime = now;
    const steps = Math.round(seconds / STEP);

    if (this.held) {
      // Remember the pointer's speed (smoothed) for when it lets go.
      const pointerSpeed = (this.goal - this.center) / seconds;
      this.speed += (pointerSpeed - this.speed) * 0.5;
    }
    const from = this.center;
    for (let i = 1; i <= steps; i++) {
      if (this.held) {
        this.center = from + ((this.goal - from) * i) / steps;
      } else {
        // A spring with just enough braking to stop at the goal without a bounce.
        const force = PULL ** 2 * (this.goal - this.center) - 2 * PULL * this.speed;
        this.speed += force * STEP;
        this.center += this.speed * STEP;
      }
      this.tail += (this.center - this.tail) * CATCH_UP * STEP;
    }

    const lag = this.center - this.tail;
    // tanh: small lags count fully, big ones level off at the limit.
    this.draw(this.center, this.limit * Math.tanh(lag / this.limit));

    if (Math.abs(this.goal - this.center) > 0.1 || Math.abs(lag) > 0.1) {
      this.frame = requestAnimationFrame(this.tick);
      return;
    }
    this.frame = 0; // held but not moving: the next hold() starts it again
    if (!this.held) {
      this.reset(this.goal);
      this.onRest();
    }
  };
}

/** Where the stretched thing is. The side that trails behind gets longer, but
    never past the walls it moves between. */
export function stretched(
  left: number,
  width: number,
  stretch: number,
  walls: { min: number; max: number },
) {
  const l = Math.max(walls.min, left - Math.max(0, stretch));
  const r = Math.min(walls.max, left + width + Math.max(0, -stretch));
  return { left: l, width: r - l };
}
