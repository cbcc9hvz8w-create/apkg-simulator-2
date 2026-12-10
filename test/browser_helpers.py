def start_from_library(page):
    """Enter study through the library, when present in this release."""
    if page.locator('#library').count():
        page.locator('#library button[data-scope=""]').click(timeout=15000)
