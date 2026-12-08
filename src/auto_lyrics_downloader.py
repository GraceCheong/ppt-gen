import requests
from bs4 import BeautifulSoup

# ==========================================
# 1. Web Crawler Function
# ==========================================

def fetch_lyrics_from_bugs(song_title, log_func=print):
    """
    Crawl lyrics through Bugs search.
    """
    import urllib.parse
    
    query = urllib.parse.quote(song_title)
    search_url = f"https://music.bugs.co.kr/search/track?q={query}"
    
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36"
    }
    
    try:
        # 1. Search for the song on Bugs
        response = requests.get(search_url, headers=headers)
        response.raise_for_status()
        
        soup = BeautifulSoup(response.text, 'html.parser')
        
        # Find the link to the detail page of the first track
        track_link_elem = soup.select_one('a.trackInfo')
        if not track_link_elem or not track_link_elem.get('href'):
            return None
            
        track_url = track_link_elem.get('href')
        
        # 2. Extract lyrics from the track detail page
        res_track = requests.get(track_url, headers=headers)
        res_track.raise_for_status()
        
        soup_track = BeautifulSoup(res_track.text, 'html.parser')
        
        # Bugs usually preserves lyrics with original line breaks in the <xmp> tag!
        xmp_elem = soup_track.select_one('xmp')
        
        if xmp_elem:
            raw_text = xmp_elem.get_text().strip()
            
            # 1. Split into lines and strip each line
            lines = [line.strip() for line in raw_text.splitlines()]
            
            # 2. Collapse multiple blank lines into at most one blank line
            cleaned_lines = []
            for line in lines:
                if line:
                    cleaned_lines.append(line)
                elif cleaned_lines and cleaned_lines[-1] != "":
                    cleaned_lines.append("")
            
            return "\n".join(cleaned_lines).strip()
            
    except Exception as e:
        log_func(f"[오류] 벅스 크롤링 중 오류가 발생했습니다: {e}")
        
    return None
