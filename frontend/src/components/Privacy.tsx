import { Link } from "react-router-dom";
import { useState } from "react";
import { useApp } from "../state";
export default function Privacy() {
  const { notify } = useApp(),
    [confirm, setConfirm] = useState(false);
  return (
    <main className="privacy-page">
      <span className="eyebrow">YOUR ART, YOUR CHOICES</span>
      <h1>A little clarity.</h1>
      <p>
        Pixel Art Studio is hosted by the operator of micutu.com. Here is what
        is saved when you create here.
      </p>
      <section>
        <h2>Your account</h2>
        <p>
          We store your username, a protected password hash and expiring server
          sessions. Your username is visible in rooms you join. No email address
          is required. Change your password or sign out on every device from
          your account menu.
        </p>
      </section>
      <section>
        <h2>Your artwork</h2>
        <p>
          Public rooms appear in the gallery and can be viewed without an
          account. Private rooms require the owner or an invited member. The
          server operator can access stored artwork and backups. Choose invited
          editors or lock drawing to control changes. Layer visibility and locks
          control drawing. Anyone with room access can inspect or export every
          layer, including hidden ones.
        </p>
        <p>
          Export any room you can view as PNG or an editable project. Owners can
          delete their rooms in room settings. Shared contributions remain part
          of the canvas until someone edits or deletes them.
        </p>
      </section>
      <section>
        <h2>Local drafts and chat</h2>
        <p>
          The demo draft, device projects, template favorites, room favorites,
          palette choice and theme stay in your browser. Device projects include
          every frame and layer, including hidden layers, and are available to
          anyone using this browser profile. Opening a template keeps the prior
          local canvas as a device copy first. Up to eight copies and 3 MB are
          supported; storage errors keep existing data. Clearing browser storage
          removes these copies. Export your project to keep a separate file.
          Local device copies are separate from server rooms and their backups.{" "}
          <Link className="text-link" to="/projects">
            Manage device projects
          </Link>
          . Live chat is held in memory, up to 50 messages per room, and
          disappears when everyone leaves or the service restarts.
        </p>
        <button
          className="button secondary"
          onClick={() => {
            if (!confirm) {
              setConfirm(true);
              return;
            }
            try {
              localStorage.removeItem("pixel-draft");
              notify("Local demo draft deleted.");
              setConfirm(false);
            } catch {
              notify("Browser storage is unavailable.");
            }
          }}
        >
          {confirm
            ? "Confirm: delete local draft"
            : "Clear my local demo draft"}
        </button>
      </section>
      <section>
        <h2>Visits and recovery copies</h2>
        <p>
          The existing self-hosted analytics service counts initial public
          landing and demo visits. It receives the page category and normal
          request metadata. Account pages, room IDs, artwork, query strings and
          invitation fragments are excluded. Do Not Track and Global Privacy
          Control disable these visit requests.
        </p>
        <p>
          Private database backups are retained for up to 14 local snapshots and
          30 recovery points encrypted before upload to Google Drive, plus the
          protected local pre-upgrade baseline. Account removal can be requested
          from the server operator. Older cloud copies move to Google Drive
          trash; its retention policy also applies.
        </p>
      </section>
      <Link className="text-link" to="/">
        Back to the gallery
      </Link>
    </main>
  );
}
