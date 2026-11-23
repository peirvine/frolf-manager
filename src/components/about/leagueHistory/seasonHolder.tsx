import Layout1 from './layouts/layout1';
import Layout2 from './layouts/layout2';
import type { LeagueHistoryEntry } from '../../../types';

export interface SeasonLayoutProps {
  league: string
  season: LeagueHistoryEntry
}

export default function SeasonHolder(props: SeasonLayoutProps) {
  // Firebase drops empty arrays, so a season with no tournament rounds has no tournamentRounds key
  const { tournamentRounds = [] } = props.season;

  const hasTournament = tournamentRounds.length > 0

  return (
    <div>
      {hasTournament ? <Layout1 {...props} /> : <Layout2 {...props} />}
    </div>
  );
};

