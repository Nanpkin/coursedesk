async function (base64, extension) {
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
    let frame = window;
    let editor;
    while (frame) {
        const active = frame.document.activeElement;
        editor = Object.values(frame.UE?.instants || {}).find(instance =>
            instance.iframe === active || instance.body?.contains(active));
        if (editor || !active?.contentDocument) break;
        frame = active.contentWindow;
    }
    if (!editor) return '请先点进要接收文件的答题框。';
    const doc = frame.document;
    const style = doc.createElement('style');
    if (doc.querySelector('style[data-course-paste]')) return '上一批文件正在上传。';
    style.dataset.coursePaste = '';
    const files = Array.from(this.files);
    if (base64) {
        const bytes = Uint8Array.from(atob(base64), ch => ch.charCodeAt(0));
        files.push(new File([bytes], 'clipboard-' + Date.now() + '.' + extension,
            {type: 'image/' + (extension === 'jpg' ? 'jpeg' : extension)}));
    }
    doc.head.append(style);
    try {
        for (const file of files) {
            const image = /\.(png|gif|jpe?g)$/i.test(file.name);
            const limit = image ? 20 : 500;
            if (file.size > limit * 1024 * 1024) return file.name + ' 超过单文件 ' + limit + ' MB 上限。';
            if (!file.size) return file.name + ' 是空文件，超星无法上传。';
            const dialog = editor.getDialog(image ? 'insertimage' : 'attachment_new');
            if (!dialog) return '当前答题框没有相应的上传入口：' + file.name;
            dialog.render();
            const root = dialog.getDom(), mask = dialog.modalMask.getDom();
            // Hide the native dialog before open() changes its display state.
            style.textContent = [root, mask].map(el => '#' + CSS.escape(el.id)).join(',') +
                '{opacity:0!important;pointer-events:none!important;visibility:hidden!important}';
            try {
                dialog.open();
                const deadline = Date.now() + 20000;
                let input, win;
                while (!input) {
                    const iframe = dialog.getDom('iframe');
                    win = iframe?.contentWindow;
                    if (win?.editor === editor)
                        input = iframe.contentDocument.querySelector('#pickfiles input[type=file]');
                    if (input) break;
                    if (dialog.isHidden() || Date.now() >= deadline) return '超星上传控件未就绪：' + file.name;
                    await pause(80);
                }
                const transfer = new win.DataTransfer();
                transfer.items.add(file);
                input.files = transfer.files;
                input.dispatchEvent(new win.Event('change', {bubbles:true}));
                const queuedBy = Date.now() + 6000;
                while (!dialog.isHidden()) {
                    const error = win.document.querySelector('.popUpload_td_state .popColorRed');
                    if (error) return file.name + '：' + error.textContent.trim();
                    if (Date.now() > queuedBy && !win.document.querySelector('.uploadFileClass'))
                        return '超星未接收文件，请检查文件类型：' + file.name;
                    await pause(150);
                }
            } finally {
                if (!dialog.isHidden()) dialog.close(false);
            }
        }
        return '';
    } finally {
        style.remove();
    }
}
