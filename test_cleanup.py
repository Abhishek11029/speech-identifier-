from app.cleanup import polish


def test_fillers_and_caps():
    assert polish("um so i think uh we should go") == "So I think we should go."


def test_scratch_that_drops_sentence():
    assert polish("Send it tomorrow. Scratch that. Send it today.") == "Send it today."


def test_no_wait_drops_clause():
    assert polish("meet at five, no wait, meet at six") == "Meet at six."


def test_commands():
    assert polish("hello new line world") == "Hello\nWorld."
    assert polish("are you coming question mark") == "Are you coming?"
    assert polish("one new paragraph two") == "One\n\nTwo."


def test_dictionary():
    assert polish("i study at iith", {"iith": "IITH"}) == "I study at IITH."
    assert polish("iith is great", {"iith": "IITH"}) == "IITH is great."


def test_dictionary_longest_phrase_wins():
    d = {"fast api": "FastAPI", "fast api server": "FastAPI server"}
    assert polish("run the fast api server", d) == "Run the FastAPI server."


def test_repeated_words_but_not_numbers():
    assert polish("this is the the plan") == "This is the plan."
    assert polish("call 11 11") == "Call 11 11."


def test_empty_and_trailing_correction():
    assert polish("") == ""
    assert polish("ship it scratch that") == ""
