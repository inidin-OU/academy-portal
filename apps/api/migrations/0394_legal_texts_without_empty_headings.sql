-- backup before: platform_legal_texts

update platform_legal_texts set
  markdown = case when markdown is null then null
    else regexp_replace(markdown, '^[ \t]*#{1,6}([ \t ​]|&nbsp;)*(\r?\n|$)', '', 'gn') end,
  html = case when html is null then null
    else regexp_replace(html, '<h([2-4])>([ \t\r\n ​]|&nbsp;|<br ?/?>)*</h\1>[ \t]*\r?\n?', '', 'g') end,
  updated_at = now()
where markdown ~ '(^|\n)[ \t]*#{1,6}([ \t ​]|&nbsp;)*(\r?\n|$)'
   or html ~ '<h([2-4])>([ \t\r\n ​]|&nbsp;|<br ?/?>)*</h\1>';
