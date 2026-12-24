import { Command } from "./Cmds";
class History {
    
    limit:number = 100;
    undos:Command[] = [];
    redos:Command[] = [];
    saveCommand:Command = null;
    transition: 'none' | 'execute' | 'undo' | 'redo' = 'none';

    constructor(limit?:number) {
        this.limit = limit || 100;     
    }

    decorate?: (command: any) => any;
    onExecute?: () => void;

    execute(command:Command) {
        if (this.decorate) command = this.decorate(command);
        let ok = false;
        this.transition = 'execute';
        try {
            ok = !!command.execute();
        } finally {
            this.transition = 'none';
        }
        if (ok){
            this.clearRedo();
            this.onExecute?.();
            var length = this.undos.length;
            if (length >= this.limit) {
                this.undos.shift();
            }
            this.undos.push(command);
            this.change(command)
        }
    }

    undo() {
        if(this.canUndo()) {
            var command = this.undos.pop();
            this.redos.push(command);
            this.transition = 'undo';
            try {
                command.undo();
            } finally {
                this.transition = 'none';
            }
            this.change(command);
        }
    }

    canUndo() {
        return !!this.undos.length
    }

    redo() {
        if (this.canRedo()) {
            var command = this.redos.pop()
            this.undos.push(command);
            this.transition = 'redo';
            try {
                command.redo();
            } finally {
                this.transition = 'none';
            }
            this.change(command)
        }
    }

    canRedo() {
        return !!this.redos.length
    }

    save() {
        this.saveCommand = this.undos[this.undos.length - 1];
    }

    dirty() {
        return this.saveCommand != this.undos[this.undos.length - 1];
    }

    clearRedo() {
        this.redos = [];
    }

    clear() {
        this.undos = [];
        this.redos = [];
        this.saveCommand = null;
        this.change();
    }

    change(cmd?:any) {

    }
}
export default History;
