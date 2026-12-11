const resourceLibrary=(()=>{
    const cache=new WeakMap();

    function tree(course){
        const files=course.files||[];
        const previous=cache.get(course);
        if(previous && previous.files===files)return previous;

        const entries=[], directories=new Map(), byPath=new Map(), children=new Map();
        // Older snapshots stored only display paths. Use any cached directory IDs
        // before synthesizing missing ancestors for these snapshots.
        for(const item of files){
            if(item.dir && item.id!=null && !byPath.has(item.full))
                byPath.set(item.full,String(item.id));
        }
        function insert(item){
            entries.push(item);
            if(!children.has(item.parentId))children.set(item.parentId,[]);
            children.get(item.parentId).push(item);
            if(item.dir)directories.set(item.id,item);
        }
        function legacyParent(path){
            if(!path)return '';
            if(byPath.has(path))return byPath.get(path);
            const split=path.lastIndexOf(' / ');
            const parent=split<0?'':path.slice(0,split);
            const id='legacy-path:'+path;
            const parentId=legacyParent(parent);
            byPath.set(path,id);
            insert({c:course,dir:true,id,parentId,path:parent,full:path,name:path.slice(split<0?0:split+3)});
            return id;
        }
        for(const f of files){
            const parentId=f.parentId==null?legacyParent(f.path):String(f.parentId);
            const id=f.id==null && f.dir?'legacy-path:'+f.full:String(f.id);
            insert({...f,c:course,id,parentId});
        }
        const result={entries,directories,children,files};
        cache.set(course,result);
        return result;
    }

    function key(item){
        if(item.dir && item.id.startsWith('legacy-path:'))
            return JSON.stringify([item.c.key,'folder',item.full]);
        return JSON.stringify([item.c.key,item.dir?'directory-id':'file',item.id]);
    }

    // Old favorites keyed folders by display path. Resolve them once, in
    // source order, so later moves and renames retain the favorite.
    function upgradeStars(courses,stars){
        const updated=new Set(stars);
        for(const c of courses){
            for(const item of tree(c).directories.values()){
                const old=JSON.stringify([c.key,'folder',item.full]);
                if(old!==key(item) && updated.delete(old))updated.add(key(item));
            }
        }
        return updated;
    }

    const normalize=text=>String(text||'').normalize('NFKC').toLowerCase();
    function oneTypo(word,term){
        if(Math.abs(word.length-term.length)>1)return false;
        let i=0;
        while(i<word.length && word[i]===term[i])i++;
        if(word.length!==term.length){
            return word.length>term.length?word.slice(i+1)===term.slice(i):word.slice(i)===term.slice(i+1);
        }
        return word.slice(i+1)===term.slice(i+1) ||
            (word[i]===term[i+1] && word[i+1]===term[i] && word.slice(i+2)===term.slice(i+2));
    }
    function matchField(field,term){
        if(field===term)return 0;
        const start=field.indexOf(term);
        if(start!==-1)return start===0?1:2;
        let cursor=0,first=-1;
        for(const char of term){
            const next=field.indexOf(char,cursor);
            if(next<0){
                if(/^[a-z]{4,}$/.test(term) && (field.match(/[a-z]+/g)||[]).some(word=>oneTypo(word,term)))return 9;
                return Infinity;
            }
            if(first<0)first=next;
            cursor=next+char.length;
        }
        return 4+Math.min(4,(cursor-first-term.length)/Math.max(1,term.length));
    }
    function search(items,query){
        const terms=normalize(query).trim().split(/\s+/).filter(Boolean);
        const ranked=[];
        for(const item of items){
            const fields=[item.name,item.path,item.c.name].map(normalize);
            let score=0;
            for(const term of terms){
                score+=Math.min(...fields.map((field,i)=>matchField(field,term)+2*i));
                if(!Number.isFinite(score))break;
            }
            if(Number.isFinite(score))ranked.push({item,score});
        }
        return ranked.sort((a,b)=>a.score-b.score).map(result=>result.item);
    }
    function extension(item){
        return (item.name.match(/\.([a-z\d]{1,10})$/i)?.[1] || item.type || '').toUpperCase();
    }
    const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
    function sorted(items,field,descending){
        if(field==='default')return items;
        function value(item){
            if(field==='course')return item.c.name;
            if(field==='path')return item.c.name+'/'+(item.path||'');
            if(field==='type')return item.dir?'':extension(item);
            return item.name;
        }
        return [...items].sort((a,b)=>Number(!!b.dir)-Number(!!a.dir) ||
            (descending?-1:1)*(collator.compare(value(a),value(b))||collator.compare(a.name,b.name)));
    }
    return {tree,key,upgradeStars,search,extension,sorted};
})();
