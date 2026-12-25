# ASCENSION

Public SoundCloud catalog tracker for theyfwnate. It shows only metrics returned by the official API. Private insights and lifetime account totals remain in [SoundCloud Insights](https://soundcloud.com/you/insights).

## No-key manual tracking

ASCENSION opens in **Manual Insights** by default. Open SoundCloud Insights separately, enter the displayed play total, and tap **Save**. Choose the date range shown with the total in Insights (usually **Past 30 days**). Choose **Lifetime** only for a confirmed all-time total. Rolling 30-day totals don't show growth or lifetime milestones. Lifetime entries compare only with other lifetime entries. Existing entries without a range remain in history as **Range unknown** and aren't used for calculations. Manual mode does not retrieve totals automatically. The browser saves your private history locally. Manual totals never populate the public catalog or get uploaded. Different devices or browsers have separate histories; clearing site data removes this history.

## Restore the optional live sync

The current app credentials were rejected by SoundCloud. To restore the sync:

1. In [SoundCloud Your Apps](https://soundcloud.com/you/apps), locate the registered app and copy its **Client ID** and **Client Secret**. Both must come from the same app; the artist login, an access token and an app ID from the website source are not substitutes. See [SoundCloud’s official registration guide](https://developers.soundcloud.com/docs/api/register-app) if you cannot find the app. Do not purchase a plan just to troubleshoot.
2. Add or replace the repository [Actions secrets](https://github.com/nate858242/ASCENSION/settings/secrets/actions) named `SOUNDCLOUD_CLIENT_ID` and `SOUNDCLOUD_CLIENT_SECRET`. Enter the values privately on GitHub; do not paste them into chats, issues, source, or logs.
3. In [SoundCloud sync](https://github.com/nate858242/ASCENSION/actions/workflows/sync.yml), run the workflow **once** on `main`. Check that **Publish snapshot** succeeds, `stats.json` appears on `main`, and the tracker shows the new timestamp. If it fails, inspect the sanitized error rather than rerunning with the same values.
4. Once verified, add a repository [Actions variable](https://github.com/nate858242/ASCENSION/settings/variables/actions) named `SOUNDCLOUD_SCHEDULE_ENABLED` with value `true` to resume the existing twice-hourly schedule. Remove or set it to `false` if SoundCloud rejects the credentials again.

Pushes and pull requests only run mocked tests and never contact SoundCloud. Run them locally with `python -m unittest -v`. A failed sync does not replace the last snapshot.
