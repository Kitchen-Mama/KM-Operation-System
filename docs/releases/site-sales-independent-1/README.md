# Independent Sales and Snapshot Preview

The gs/ files are the exact Owner-update artifacts for this release; they are not executed by GitHub Pages.
Replace the existing 01_router and 98_snapshot definitions, and add the 100_ file once. Keep other GS files unchanged and update the existing /exec deployment.

The frontend policy remains paired with the existing production profile. The additive getTable projection needs the new router and 100_ source; old raw table responses are rejected.

Avg Sales uses the existing normalized daily-sales calculator independently of allocation Snapshot. A manual display preview does not authorize recommendations. The normal daily run after both gaps replaces the preview only on successful full publication.

Owner-run entry: runSiteAllocationSnapshotDisplayTestOnce.
Read-only progress: siteAllocationSnapshotDisplayTestStatus.
Do not change or install daily schedules for this test. Do not re-run an active job.

Cloud/real-data acceptance is manual; offline synthetic tests do not establish production completion or speed.
