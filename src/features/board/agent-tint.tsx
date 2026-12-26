/**
 * The tint over a tile whose agent wrote at `since`. A tile drawn again (moved, dragged, back from a
 * filter) restarts its animations, so each start is brought to where the tint has got to.
 */
export const AgentTint = ({ since }: { since: number }) => (
  <span
    aria-hidden="true"
    className="agent-tint"
    onAnimationStart={({ currentTarget }) => {
      for (const animation of currentTarget.getAnimations()) animation.currentTime = Date.now() - since;
    }}
  />
);
