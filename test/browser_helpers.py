def start_from_library(page):
    """Enter study through the library, when present in this release."""
    if page.locator('#library').count():
        page.locator('#library button[data-scope=""]').click(timeout=15000)


def open_study_tools(page):
    button = page.locator('#study-tools')
    if button.is_visible() and not page.locator('#study-tools-dialog[open]').count():
        button.click()


def close_study_tools(page):
    dialog = page.locator('#study-tools-dialog[open]')
    if dialog.count():
        dialog.get_by_role('button', name='閉じる', exact=True).click()


def click_study_tool(page, name):
    open_study_tools(page)
    page.get_by_role('button', name=name, exact=True).click()


def choose_study_option(page, control, *args, **kwargs):
    open_study_tools(page)
    control.select_option(*args, **kwargs)
    close_study_tools(page)


def show_daily_limit(page, bucket, scope='deck'):
    page.locator(f'#limit-{bucket}-tab-{scope}').click()
