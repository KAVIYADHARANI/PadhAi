"""Fixed replies to greetings, thanks and goodbyes, so they need no notes and no AI call."""

from __future__ import annotations

import re

# Only when the whole message is small talk: "hi, what is a mutex?" is a question.
# shortcut: a short word list, extend it when a real greeting is missed.
_END = r"(?:\s+(?:there|all|boss|da|bro|again|a lot|so much|very much))*[\W_]*$"
_START = r"^\s*(?:\[[^\]]*\]\s*)*"  # the lesson chat puts [Context: ...] in front
_REPLIES = [
    (
        rf"(?:h+i+|he+y+|hello+|vanakkam|namaste|good (?:morning|afternoon|evening)){_END}",
        "Hi! Ask me anything about your uploaded notes.",
    ),
    (
        rf"(?:thanks?|thank you|thx|nandri|romba nandri|super thanks){_END}",
        "You're welcome! Ask me if anything else in your notes is unclear.",
    ),
    (
        rf"(?:bye|bye bye|goodbye|good night|see you){_END}",
        "Bye! Your notes will be here when you come back.",
    ),
]
_PATTERNS = [(re.compile(_START + p, re.IGNORECASE), reply) for p, reply in _REPLIES]


def small_talk_reply(message: str) -> str | None:
    """The fixed reply, or None when the message is anything else."""
    return next((reply for pattern, reply in _PATTERNS if pattern.match(message)), None)
