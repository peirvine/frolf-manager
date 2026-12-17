import { RoundDetails } from "../../scorecards/roundList";
import type { StoredCard } from "../../../types";

import '../../scorecards/scorecards.scss'

// `rounds` are the tournament's cards, in the order they were picked; one that couldn't be read is null
export default function TournamentResults({ rounds }: { rounds: Array<StoredCard | null> }) {
  return (
    <div>
      <h3>Tournament Results</h3>
      {rounds.filter((value): value is StoredCard => value !== null).map((value, i) => (
        <div key={i}>
          <p className="courseName"><strong>{value.Course}</strong>: {value.Layout}</p>
          <RoundDetails round={value} />
        </div>
      ))}
    </div>
  );
}
