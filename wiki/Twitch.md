# Twitch chat

Press **+**, then **Read a Twitch chat**, and type a channel's name or paste its address. You don't need an account. Chat starts from the moment you open it, because Twitch doesn't send what came before.

- Twitch's own emotes show as pictures. Emotes from BetterTTV, FrankerFaceZ and 7TV stay as words.
- The list on the right is the people who have talked, not everyone watching.
- A channel's rules, such as followers only, are next to its name.
- When a moderator removes messages, they go here too.
- Twitch and its picture server see your IP address, as they do on its own site.

## Talking

Twitch only lets an app post with an access token from your account. For now you have to make one yourself, with [Twitch's command-line tool](https://dev.twitch.tv/docs/cli/token-command/):

1. Register an app in Twitch's developer console with the redirect address `http://localhost:3000`.
2. Run `twitch token -u -s 'chat:read chat:edit'` and give it the app's ID and secret.
3. Open **Twitch settings** from the Twitch menu, press **Talk in chat too**, and paste the token with your Twitch name.

These tokens stop working after some hours. Keep them to yourself: anyone who has one can chat as you until it runs out.

Whispers, polls, predictions and moderation aren't available to apps through chat.
