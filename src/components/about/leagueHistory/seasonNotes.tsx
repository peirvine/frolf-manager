import './leagueHistory.scss'

export default function SeasonNotes (notes: { notes: string }) {
  return (
    <div className="historyCard seasonNotesCard">
      <h3>A Note from the League Commissioner</h3>
      <blockquote>{notes.notes}</blockquote>
    </div>
  );
};
